import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { listAuditEvents, AUDIT_LIST_MAX_LIMIT } from "@/services/auditLog";
import { requireAdmin } from "@/services/routeGuard";
import { canSeeVatCheck, VAT_CHECK_EVENT } from "@/services/vatCheckViewer";
import { consultationIdSchema } from "@/schemas/invoiceClaimRelease";

export const dynamic = "force-dynamic";

/**
 * Task 3.10 (docs/AUDIT_REPORT.md §7.2-A9) — admin read of `audit_events`.
 *
 * Admin-only: `requireAdmin` here AND `ADMIN_ONLY_RULES` in `proxy.ts`, same
 * defense-in-depth as `/api/stale-pending`. Read-only; reading writes no event.
 *
 * Query (all optional, `.strict()`: an unknown or repeated key is a 400, never
 * silently ignored — a typo in a filter must not return the unfiltered trail):
 * - `since`          ISO 8601 with offset; events at or after it.
 * - `event`          event-name prefix (§7.2-A9), compared literally: `claim` →
 *                    `claim.admin_release`; `auth.login` also matches
 *                    `auth.login_failed` (filter that one out by `outcome`).
 * - `consultationId` exact match.
 * - `before`         cursor: the `nextCursor` of the previous page.
 * - `limit`          1–200, default 50.
 *
 * Newest first (`id DESC`). A DB failure is a 503 with no `events` key, never
 * an empty list: "no events" and "could not read" must not look alike.
 */
const DEFAULT_LIMIT = 50;

const querySchema = z
  .object({
    // Zod accepts offsets `Date` cannot parse (`+99:99`): refuse the Invalid Date
    // here, or it reaches Postgres and reads as a 503 outage.
    since: z
      .string()
      .datetime({ offset: true })
      .transform((s) => new Date(s))
      .refine((d) => !Number.isNaN(d.getTime())),
    event: z.string().min(1).max(64).regex(/^[a-z_]+(\.[a-z_]*)*$/),
    consultationId: consultationIdSchema,
    // ≤ 18 digits: always fits a Postgres bigint, so the cast cannot fail.
    before: z.string().regex(/^[1-9][0-9]{0,17}$/),
    limit: z
      .string()
      .regex(/^[1-9][0-9]{0,2}$/)
      .transform(Number)
      .refine((n) => n <= AUDIT_LIST_MAX_LIMIT),
  })
  .partial()
  .strict();

const invalidQuery = () =>
  NextResponse.json(
    { error: { code: "invalid_query", message: "Filtros de auditoría no válidos." } },
    { status: 400 },
  );

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  const raw: Record<string, string> = Object.create(null);
  for (const [key, value] of req.nextUrl.searchParams) {
    if (key in raw) return invalidQuery();
    raw[key] = value;
  }
  const parsed = querySchema.safeParse(raw);
  if (!parsed.success) return invalidQuery();
  const q = parsed.data;

  try {
    const { events, nextCursor } = await listAuditEvents({
      since: q.since,
      eventPrefix: q.event,
      // `invoice.vat_check` is read by one account only (`VAT_CHECK_VIEWER_ID`); every other admin never receives it.
      excludeEventPrefix: canSeeVatCheck(guard.payload.sub) ? undefined : VAT_CHECK_EVENT,
      consultationId: q.consultationId,
      beforeId: q.before,
      limit: q.limit ?? DEFAULT_LIMIT,
    });
    return NextResponse.json({ events, count: events.length, nextCursor });
  } catch (err) {
    // The DB message may name hosts or parameters: log only its code (SQLSTATE
    // such as 42P01 / 57014, or ECONNREFUSED), enough to tell the causes apart.
    const code = (err as { code?: unknown } | null)?.code;
    console.error("[audit] no se pudo leer audit_events", typeof code === "string" ? code : "sin código");
    return NextResponse.json(
      { error: { code: "audit_unavailable", message: "No se pudo consultar el registro de auditoría. Intente de nuevo." } },
      { status: 503 },
    );
  }
}
