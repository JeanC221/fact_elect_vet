import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { requireAdmin } from "@/services/routeGuard";
import { listHistoryOrphans, repairHistoryOrphan, type RepairOutcome } from "@/services/invoiceHistoryRepair";
import { HISTORY_REPAIR_OUTCOMES } from "@/mappers/historyRepairOutcome";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { SiigoApiError } from "@/services/siigoApi";
import { InvalidHistoryEntryError } from "@/services/invoiceHistoryStore";
import { createDeadline } from "@/services/httpTimeout";
import { historyRepairBodySchema } from "@/schemas/historyRepair";
import { withAudit } from "@/services/withAudit";
import { describeHistoryRepair } from "@/mappers/auditEvent";

export const dynamic = "force-dynamic";
// REPAIR_BUDGET_MS + 20 s margin (same pattern as the queue route).
export const maxDuration = 80;

/**
 * Task 4.7 — admin repair of stamped documents missing their history row
 * (`docs/AUDIT_REPORT.md` §6.2-C; the logic lives in `invoiceHistoryRepair`).
 *
 * Admin-only: `requireAdmin` here AND `ADMIN_ONLY_RULES` in `proxy.ts`.
 * - GET → the orphans (queries 3a–3c of `docs/sql/SQL_T4_verificacion.sql`).
 *   A database failure is an error, never an empty list ("sin huérfanos").
 * - POST `{ documentId }` → one Siigo read (Siigo token + 1 GET, both under the
 *   deadline) and the row; `already_present` without touching Siigo.
 */

/** Siigo token + one detail GET (each GET capped at 30 s by the reconciliation helpers). */
const REPAIR_BUDGET_MS = 60_000;

const databaseUnavailable = (what: string) =>
  NextResponse.json(
    { error: { code: "database_unavailable", message: `No se pudo ${what}: la base de datos no respondió. Reintente.` } },
    { status: 503 },
  );

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  try {
    const orphans = await listHistoryOrphans();
    return NextResponse.json({ orphans, count: orphans.length });
  } catch (err) {
    console.error("[history-repair] no se pudo listar los huérfanos:", err);
    return databaseUnavailable("consultar los documentos sin historial");
  }
}

function outcomeResponse(result: RepairOutcome): NextResponse {
  switch (result.outcome) {
    case "repaired":
      return NextResponse.json(result);
    case "already_present":
      return NextResponse.json(result);
    case "not_found":
      return NextResponse.json(
        { error: { code: HISTORY_REPAIR_OUTCOMES.not_found.audit.code, message: "Ninguna emisión registrada corresponde a ese documento." } },
        { status: 404 },
      );
    case "not_repairable":
      return NextResponse.json(
        {
          error: {
            code: HISTORY_REPAIR_OUTCOMES.not_repairable.audit.code,
            message:
              `El documento no está confirmado (estado ${result.status}): no se repara aquí. ` +
              "Revíselo en Siigo Nube y en Emisiones bloqueadas (reconciliación pendiente, T6).",
          },
        },
        { status: 409 },
      );
    case "mismatch":
      return NextResponse.json(
        { error: { code: HISTORY_REPAIR_OUTCOMES.mismatch.audit.code, message: `${result.detail} No se escribió nada.` } },
        { status: 409 },
      );
    case "claim_changed":
      return NextResponse.json(
        {
          error: {
            code: HISTORY_REPAIR_OUTCOMES.claim_changed.audit.code,
            message: "La emisión cambió de estado mientras se reparaba. No se escribió nada; actualice la lista.",
          },
        },
        { status: 409 },
      );
  }
}

async function postRepair(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(REPAIR_BUDGET_MS);
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    raw = undefined;
  }
  const parsed = historyRepairBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_payload", message: "Debe indicar el documento a reparar." } },
      { status: 400 },
    );
  }

  try {
    const result = await repairHistoryOrphan(parsed.data.documentId, {
      getSiigo: () => getSiigoAccessToken(undefined, deadline),
      deadline,
    });
    return outcomeResponse(result);
  } catch (err) {
    if (err instanceof SiigoApiError) {
      // Checked before the auth branch: a token request cut by the deadline is a timeout too.
      const timedOut = err.code === "request_timeout" || err.code === "request_budget_exhausted";
      const message = err instanceof SiigoAuthError && !timedOut ? "Error de autenticación con Siigo." : err.message;
      return NextResponse.json({ error: { code: err.code, message: `${message} No se escribió nada.` } }, { status: timedOut ? 504 : 502 });
    }
    if (err instanceof InvalidHistoryEntryError) {
      return NextResponse.json(
        { error: { code: "invalid_payload", message: "El documento leído en Siigo no produce una fila de historial válida. No se escribió nada." } },
        { status: 502 },
      );
    }
    // Database, configuration or an unparseable Siigo body: not told apart here,
    // so the message does not claim which. The transaction rolled back.
    console.error("[history-repair] falló la reparación de", parsed.data.documentId, err);
    return NextResponse.json(
      {
        error: {
          code: "default",
          message: "No se pudo reparar el historial (base de datos, configuración o respuesta de Siigo ilegible; ver el registro del servidor). No se escribió nada.",
        },
      },
      { status: 500 },
    );
  }
}

// Task 3.8 (D6): `history.repair` — one event per POST; the GET listing writes none.
export const POST = withAudit(describeHistoryRepair, postRepair);
