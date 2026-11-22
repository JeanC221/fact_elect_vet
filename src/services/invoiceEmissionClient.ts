import { buildInvoicePayloadFromQuickEdit, formatCOP, sumQuickEditItems, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { parseHistoryResult, type HistoryResult } from "@/mappers/invoiceHistory";
import { EMISSION_GATE_MESSAGES, type EmissionGate } from "@/mappers/emissionModeState";
import type { ProvetToSiigoOptions } from "@/mappers/provetToSiigo";
import { buildCustomerRef, customerRefSource, idOnlySnapshot, type CustomerRefInput } from "@/mappers/customerRef";
export type { CustomerRefInput };
import { siigoInvoiceResponseSchema, type SiigoInvoicePayload, type SiigoInvoiceResponse } from "@/schemas/siigo";
import { externalInvoiceMatchErrorSchema, type ExternalInvoiceMatch } from "@/schemas/invoiceRequest";
import type { ApiRequestOptions, ApiResult } from "./apiClient";
import { failureError, holdsEmission, lostResponseError, retryWithBackoff, sendOrLost, SERVER_RETRIED_CODES, translateSiigoError, type TranslatedError } from "./errorTranslator";

/**
 * Plan D · D3 (`docs/PLAN_FACTURAR_DIRECTO.md` §2) — the ONE send path of `POST /api/invoices`, for the
 * drawer and the direct button alike. Moved out of `page.tsx` (`handleSubmit`) unchanged: same payload
 * builder, same body, one `Idempotency-Key` per submit kept across the 5 retries. The only difference is
 * `origin: "direct"` on the direct path; the drawer sends no `origin` (server default `drawer`), so its body
 * is byte-for-byte what it was. No React here: `useInvoiceEmission` holds the state.
 */

export type EmissionOrigin = "drawer" | "direct";

/** What is emitted: the row key (V2.3: the Provet invoice number), the detail its form was built from (null = row gone), and the path. */
export interface EmissionTarget {
  consultationId: string; // the queue row's id (`documentKey`); the Provet ids travel in `detail`
  detail: QuickEditDetail | null;
  origin: EmissionOrigin;
}

export interface EmissionSettings extends ProvetToSiigoOptions {
  gate: EmissionGate;
}

export interface EmissionDeps {
  request: (path: string, opts: ApiRequestOptions) => Promise<ApiResult<unknown>>;
  newKey: () => string;
  onRetry?: (attempt: number) => void;
}

export type EmissionOutcome =
  | { kind: "not_sent"; error: TranslatedError }
  | { kind: "accepted" | "pending"; response: SiigoInvoiceResponse; server: HistoryResult | null }
  | { kind: "rejected"; response: SiigoInvoiceResponse; server: HistoryResult | null; error: TranslatedError }
  | { kind: "external_match"; matches: ExternalInvoiceMatch[] }
  | { kind: "held"; error: TranslatedError; cause: unknown }
  | { kind: "failed"; error: TranslatedError; cause: unknown };

/** F.8 — a 409 `external_invoice_match` read by the client: nothing was sent, the dialog takes over. */
class ExternalMatchFound extends Error {
  constructor(readonly matches: ExternalInvoiceMatch[]) {
    super("external_invoice_match");
    this.name = "ExternalMatchFound";
  }
}

const notSent = (code: string, message: string, severity: TranslatedError["severity"], retryable: boolean): EmissionOutcome =>
  ({ kind: "not_sent", error: { code, message, severity, quickAction: "none", retryable } });

/**
 * C-15: `netConfirmed` travels as its own field, never inferred from the payload, so the route re-verifies
 * a real credit note before honoring it. Task 4.5: `history` is display-only. F.8: `confirmedExternalMatches`
 * only after the dialog, exactly the FVs it showed (the server re-checks the set). Key order is the wire format.
 */
export function emissionBody(target: EmissionTarget, values: QuickEditFormValues, payload: SiigoInvoicePayload, confirmedExternalMatches?: string[]) {
  // C-11 / D — Provet's header total, so the server checks it against the lines. Thrown, never defaulted: a
  // missing value would silently disable the server-side half of the guard.
  const expectedTotal = target.detail?.total;
  if (expectedTotal === undefined) throw new Error("No se pudo determinar el total de Provet para esta consulta.");
  // V2.3 (D-2/D-3) — the server checks both against Provet; a row without them (cached, draft) sends nothing.
  // V1.5 — `consultationId: null` is a counter sale (the server reads it by invoice id); absent is refused.
  const { invoiceId, consultationId } = target.detail ?? {};
  if (!invoiceId || consultationId === undefined || (consultationId !== null && !consultationId.trim())) throw new Error("Esta fila no trae la factura de Provet. Recargue la cola y vuelva a intentarlo. No se envió nada a Siigo.");
  return {
    documentKey: target.consultationId, invoiceId, consultationId, expectedTotal, payload, netConfirmed: values.netConfirmed,
    history: { formSnapshot: values, patientName: target.detail?.patientName },
    ...(confirmedExternalMatches ? { confirmedExternalMatches } : {}),
    ...(target.origin === "direct" ? { origin: "direct" as const } : {}),
  };
}

/** Defense in depth: the buttons are already off when !canEmit. Checked before anything changes state. */
export function gateRefusal(settings: EmissionSettings): EmissionOutcome | null {
  return settings.gate.canEmit ? null : notSent("mode_not_confirmed", EMISSION_GATE_MESSAGES[settings.gate.reason] ?? "No se pudo confirmar el modo de emisión.", "warning", true);
}

export async function submitEmission(
  deps: EmissionDeps, target: EmissionTarget, values: QuickEditFormValues,
  opts: { settings: EmissionSettings; confirmedExternalMatches?: string[]; customerRef?: CustomerRefInput },
): Promise<EmissionOutcome> {
  const { settings } = opts;
  const refused = gateRefusal(settings);
  if (refused) return refused;
  try {
    // Plan CE · CE3 — an existing customer with an email in Siigo, flag on: only its document (`customerRef.ts`). Otherwise today's body.
    const ref = opts.customerRef ? customerRefSource(opts.customerRef, values) : null;
    const build = { enforceTotalMatch: !values.netConfirmed };
    const payload: SiigoInvoicePayload | undefined = ref
      ? buildInvoicePayloadFromQuickEdit([], [], [], target.consultationId, values, { ...settings, customer: (client) => buildCustomerRef(client, ref.email) }, target.detail ?? undefined, build)
      : buildInvoicePayloadFromQuickEdit([], [], [], target.consultationId, values, settings, target.detail ?? undefined, build);
    if (!payload) return notSent("payload_not_built", "No se pudo preparar la factura con estos datos. No se envió nada. Cierre el panel, vuelva a abrir la consulta y reintente; si se repite, avise al área que corresponde.", "error", false);
    const body = emissionBody(target, ref ? idOnlySnapshot(values, ref) : values, payload, opts.confirmedExternalMatches);
    const idempotencyKey = deps.newKey();
    const { response, server } = await retryWithBackoff(async () => {
      const { ok, status, data } = await sendOrLost("invoice", () => deps.request("/api/invoices", { method: "POST", idempotencyKey, body }));
      if (!ok && status === 409) {
        const match = externalInvoiceMatchErrorSchema.safeParse(data);
        if (match.success) throw new ExternalMatchFound(match.data.error.matches);
      }
      if (!ok) throw failureError("invoice", status, data as { error?: { code?: string; message?: string } } | null, "Error al emitir la factura.");
      // M.4: a 2xx the browser cannot read is "created, unknown which" — never the generic «verifique los datos».
      const parsed = siigoInvoiceResponseSchema.safeParse(data);
      if (!parsed.success) throw lostResponseError("invoice", status);
      return { response: parsed.data, server: parseHistoryResult(data) };
    }, { maxRetries: 5, nonRetryableCodes: SERVER_RETRIED_CODES, onRetry: (n) => deps.onRetry?.(n) });
    if (response.status === "Accepted") return { kind: "accepted", response, server };
    if (response.status === "Rejected") return { kind: "rejected", response, server, error: rejectedError(response) };
    return { kind: "pending", response, server };
  } catch (cause) {
    // F.8 — not an error: nothing was sent; the dialog asks to check Siigo Nube first.
    if (cause instanceof ExternalMatchFound) return { kind: "external_match", matches: cause.matches };
    const error = translateSiigoError(cause);
    // M.4 — the invoice may exist (or another puesto holds the claim): no second try from here.
    return holdsEmission(error.code) ? { kind: "held", error, cause } : { kind: "failed", error, cause };
  }
}

/** E-08 — the DIAN refused it: never offered again from here. */
function rejectedError(response: SiigoInvoiceResponse): TranslatedError {
  const number = response.number ?? response.id;
  return { code: "rejected", message: `La DIAN rechazó la factura ${number}. No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube.`, detail: response.stamp?.errors || response.stamp?.observations || undefined, severity: "error", quickAction: "none", retryable: false };
}

/** E-13 — number, client and value; the CUFE is in the history, not in a toast. */
export function emissionToast(outcome: { kind: "accepted" | "pending"; number: string | number }, detail: QuickEditDetail | null) {
  if (outcome.kind === "pending") return { tone: "warn" as const, title: "Factura enviada, esperando a la DIAN.", detail: "No hay que hacer nada." };
  const value = formatCOP(sumQuickEditItems(detail?.items ?? [])).replace("$", "$ ");
  return { tone: "ok" as const, title: `Factura ${outcome.number} emitida.`, detail: [detail?.clientName, value, "aceptada por la DIAN"].filter(Boolean).join(" · ") };
}
