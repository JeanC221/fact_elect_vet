import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { ADMIN_RELEASE_IN_FLIGHT_MINUTES, listOpenClaims, releaseClaimAsAdmin } from "@/services/invoiceClaims";
import { listReconcileState, readCronHeartbeat } from "@/services/claimReconcileStatus";
import { requireAdmin } from "@/services/routeGuard";
import { withAudit } from "@/services/withAudit";
import { describeInvoiceClaimRelease } from "@/mappers/auditEvent";
import { consultationIdSchema } from "@/schemas/invoiceClaimRelease";

export const dynamic = "force-dynamic";

/**
 * Admin view + unblock for emission claims.
 *
 * Admin-only enforcement lives in proxy.ts (ADMIN_ONLY_RULES), which
 * runs at the edge before this handler and returns 403 for the employee role.
 * That is the same mechanism protecting /api/emission-mode — the check is
 * server-side, not merely a hidden button.
 *
 * Exists because the claim design deliberately keeps a consultation blocked
 * when a Siigo call fails ambiguously (timeout, dropped socket, 5xx). Without
 * an unblock path, one dropped connection wedges that consultation forever and
 * the only remedy is hand-written SQL against the production database.
 */

/** Never throws: any failure reading or formatting the heartbeat is `unreadable`, so the panel warns instead of the list failing. */
async function heartbeatWire() {
  try {
    const h = await readCronHeartbeat();
    if (!h) return { status: "none" as const };
    return { status: "ok" as const, lastRunAt: h.lastRunAt.toISOString(), outcome: h.outcome, code: h.code };
  } catch {
    return { status: "unreadable" as const };
  }
}

/** GET — list every claim an admin might need to act on (anything not cleanly emitted). */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  try {
    const claims = await listOpenClaims();
    // Task 6.11 — the reconciliation state rides along but never hides the list: a failure here
    // is reported as `null`/`unreadable`, which the panel shows as a warning, not as «all fine».
    const [state, heartbeat] = await Promise.all([
      listReconcileState().catch(() => null),
      heartbeatWire(),
    ]);
    const byId = new Map((state ?? []).map((s) => [s.consultationId, s]));
    return NextResponse.json({
      claims: claims.map((c) => {
        const s = byId.get(c.consultationId);
        return {
          ...c,
          reconcile: s
            ? {
                checkedAt: s.checkedAt?.toISOString() ?? null,
                absentCount: s.absentCount,
                firstAbsentAt: s.firstAbsentAt?.toISOString() ?? null,
                absentProven: s.absentProven,
              }
            : null,
        };
      }),
      count: claims.length,
      heartbeat,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al consultar las emisiones bloqueadas.";
    return NextResponse.json({ error: { code: "default", message } }, { status: 500 });
  }
}

/** M.3 — the attempt may still be running (§16.3-B). */
function inFlightResponse(minutesSinceStart: number): NextResponse {
  const ago = minutesSinceStart < 1 ? "hace menos de un minuto" : minutesSinceStart === 1 ? "hace 1 minuto" : `hace ${minutesSinceStart} minutos`;
  return NextResponse.json(
    {
      error: {
        code: "claim_may_be_in_flight",
        message:
          `Esta emisión puede seguir en curso (empezó ${ago}). Espere a que pasen ${ADMIN_RELEASE_IN_FLIGHT_MINUTES} minutos ` +
          "o a la revisión automática; desbloquearla ahora permitiría emitir el mismo documento dos veces.",
      },
    },
    { status: 409 },
  );
}

/**
 * DELETE ?consultationId=… — release a stuck claim so the consultation can be
 * billed again. Task 3.5 (D5): the 200 also names the state and invoice id the
 * deleted row held (`previousStatus`, `previousInvoiceId`) — the panel ignores
 * them; `claim.admin_release` records them.
 */
async function releaseClaim(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  const raw = new URL(req.url).searchParams.get("consultationId");
  const parsed = consultationIdSchema.safeParse(raw ?? "");
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: "invalid_consultation_id", message: "Debe indicar la consulta a desbloquear." } },
      { status: 400 },
    );
  }

  try {
    const result = await releaseClaimAsAdmin(parsed.data);
    if (result.outcome === "released") {
      return NextResponse.json({
        released: true,
        consultationId: parsed.data,
        previousStatus: result.previous.status,
        previousInvoiceId: result.previous.invoiceId,
      });
    }
    if (result.outcome === "not_found") {
      return NextResponse.json(
        { error: { code: "claim_not_found", message: "Esta consulta no tiene ninguna emisión bloqueada." } },
        { status: 404 },
      );
    }
    if (result.outcome === "refused_in_flight") return inFlightResponse(result.minutesSinceStart);
    if (result.outcome === "refused_unproven") {
      // M.3 / Q1 of §16.6 — an `unknown` is released only once the reconciler proved the invoice absent.
      return NextResponse.json(
        {
          error: {
            code: "claim_not_proven_absent",
            message:
              "Todavía no se ha comprobado que esta factura no exista en Siigo. La revisión automática la busca cada hora: " +
              "cuando dos búsquedas con al menos 10 minutos de diferencia no la encuentren, se podrá desbloquear. " +
              "Si la factura aparece en Siigo Nube, no la desbloquee: ya está emitida.",
          },
        },
        { status: 409 },
      );
    }
    if (result.outcome === "refused_unconfirmed") {
      // Task 11.9b — the credit note lives in Siigo without a DIAN `Accepted`; the DIAN pass closes the claim.
      return NextResponse.json(
        {
          error: {
            code: "claim_annulment_unconfirmed",
            message:
              "La nota crédito de esta consulta está en Siigo sin aceptación de la DIAN: la factura sigue vigente. " +
              "El bloqueo se cierra solo cuando la DIAN la acepte; desbloquearla permitiría facturar de nuevo una consulta ya facturada.",
          },
        },
        { status: 409 },
      );
    }
    return NextResponse.json(
      {
        error: {
          code: "claim_emitted",
          message:
            "Esta consulta ya tiene una factura emitida ante la DIAN. Desbloquearla permitiría emitir un documento duplicado. " +
            "Para volver a facturarla, anule la factura con una nota crédito.",
        },
      },
      { status: 409 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al desbloquear la consulta.";
    return NextResponse.json({ error: { code: "default", message } }, { status: 500 });
  }
}

export const DELETE = withAudit(describeInvoiceClaimRelease, releaseClaim);
