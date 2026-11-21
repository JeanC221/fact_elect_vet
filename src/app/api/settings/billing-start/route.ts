import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireAdmin, requireSession } from "@/services/routeGuard";
import { sessionUserId } from "@/services/auth";
import { withAudit } from "@/services/withAudit";
import { describeBillingStartChange } from "@/mappers/auditEvent";
import {
  BillingStartStoreError,
  readBillingStart,
  writeBillingStart,
} from "@/services/billingStartStore";
import { billingStartBodySchema, billingStartRangeError } from "@/schemas/billingStart";

export const dynamic = "force-dynamic";

/**
 * F.1 (§19.2-A) — the billing cutoff. GET: any session (reception sees the
 * «Anterior al inicio de la app» section, F.4). PUT: admin only, audited as
 * `config.billing_start` with the value before and after.
 *
 * Fail closed: an unreadable cutoff is never answered as «no cutoff» — in
 * Production that would read as "everything is billable" (F.3).
 */

function errorResponse(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

const SETTINGS_MISSING_MESSAGE =
  "Falta la configuración de la fecha de corte en la base de datos (docs/sql/SQL_F_fecha_corte.sql). Avise al área que corresponde.";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  try {
    return NextResponse.json(await readBillingStart());
  } catch (err) {
    if (err instanceof BillingStartStoreError && err.code === "row_missing") {
      return errorResponse(503, "settings_missing", SETTINGS_MISSING_MESSAGE);
    }
    console.error("[billing-start] lectura fallida", { code: err instanceof BillingStartStoreError ? err.code : "unknown" });
    return errorResponse(503, "storage_unavailable", "No se pudo leer la fecha de corte. Reintente.");
  }
}

async function putBillingStart(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = undefined;
  }
  const parsed = billingStartBodySchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, "invalid_payload", "Fecha de corte inválida: envíe fecha y hora con zona horaria.");
  }
  const at = new Date(parsed.data.billingStartAt);
  const range = billingStartRangeError(at, new Date());
  if (range) {
    const message =
      range === "too_early"
        ? "La fecha de corte no puede ser de hace más de un día: lo facturado a mano desde entonces quedaría en la cola."
        : "La fecha de corte no puede estar a más de 7 días en el futuro.";
    return errorResponse(400, "billing_start_out_of_range", message);
  }

  const expected = parsed.data.expectedBillingStartAt;
  try {
    return NextResponse.json(
      await writeBillingStart({ at, expected: expected === null ? null : new Date(expected), staffUserId: sessionUserId(guard.payload) }),
    );
  } catch (err) {
    const code = err instanceof BillingStartStoreError ? err.code : "unknown";
    if (code === "row_missing") return errorResponse(503, "settings_missing", SETTINGS_MISSING_MESSAGE);
    if (code === "conflict") {
      return NextResponse.json(
        {
          error: { code: "billing_start_conflict", message: "Otro administrador cambió la fecha de corte mientras la editaba. Revise el valor actual." },
          current: (err as BillingStartStoreError).current ?? null,
        },
        { status: 409 },
      );
    }
    console.error("[billing-start] escritura fallida", { code });
    // Rolled back (or never reached the database): nothing was saved.
    if (code === "query_failed") return errorResponse(503, "storage_unavailable", "No se pudo guardar la fecha de corte. Reintente.");
    // The COMMIT may have landed: reload before retrying.
    return errorResponse(500, "storage_error", "No se pudo confirmar si la fecha de corte se guardó. Recargue la página.");
  }
}

export const PUT = withAudit(describeBillingStartChange, putBillingStart);
