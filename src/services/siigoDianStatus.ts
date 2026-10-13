import { SiigoApiError } from "@/services/siigoApi";
import type { Deadline } from "@/services/httpTimeout";
import { getInvoiceBody, getSiigoJson, type RateLimitWait } from "@/services/invoiceReconciliation";
import { formatStampErrors, type DianStampRead } from "@/mappers/dianStatus";

/**
 * Task 11.5 — raw readers of the DIAN `stamp` and of `/stamp/errors`
 * (docs/AUDIT_REPORT.md §10.2-C). Pure I/O, NO decision: `decideDianTransition`
 * (11.4) decides. Only a 404 is an answer ("Siigo no lo encuentra", never
 * "borrado"); a 429/401/5xx, a timeout, an exhausted deadline or an unreadable
 * body THROW — they are never read as "absent". Siigo's status is not leaked
 * into the returned value. Task 10.8: with `wait`, a 429 gets one wait inside
 * the deadline first; a second 429, or no time for the wait, throws as before.
 */
export type StampReadResult = { kind: "found"; stamp: DianStampRead } | { kind: "not_found" };

function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** Body of a GET → the `stamp` block as 11.4 reads it. A body that is not an object is unreadable, not "absent". */
export function toStampRead(body: unknown): DianStampRead {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new SiigoApiError("invalid_payload", "La respuesta de Siigo no tiene el formato esperado.");
  }
  const stamp = (body as Record<string, unknown>).stamp;
  if (stamp === undefined || stamp === null) return "absent";
  if (typeof stamp !== "object" || Array.isArray(stamp)) {
    throw new SiigoApiError("invalid_payload", "El bloque `stamp` de Siigo no tiene el formato esperado.");
  }
  const s = stamp as Record<string, unknown>;
  return { statusRaw: str(s.status), cufe: str(s.cufe), cude: str(s.cude) };
}

function is404(err: unknown): boolean {
  return err instanceof SiigoApiError && err.status === 404;
}

/** `GET /v1/invoices/{id}` → its `stamp`. 404 → `not_found`; anything else that fails throws. */
export async function readInvoiceStamp(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<StampReadResult> {
  let body: unknown;
  try {
    body = await getInvoiceBody(invoiceId, accessToken, partnerId, deadline, "el estado DIAN de la factura", wait);
  } catch (err) {
    if (is404(err)) return { kind: "not_found" };
    throw err;
  }
  return { kind: "found", stamp: toStampRead(body) };
}

/** `GET /v1/credit-notes/{id}` → its `stamp`. Same contract as `readInvoiceStamp`. */
export async function readCreditNoteStamp(
  creditNoteId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<StampReadResult> {
  let body: unknown;
  try {
    body = await getSiigoJson(
      `/v1/credit-notes/${encodeURIComponent(creditNoteId)}`,
      accessToken,
      partnerId,
      deadline,
      "el estado DIAN de la nota crédito",
      wait,
    );
  } catch (err) {
    if (is404(err)) return { kind: "not_found" };
    throw err;
  }
  return { kind: "found", stamp: toStampRead(body) };
}

/** `GET /v1/invoices/{id}/stamp/errors` → sanitized text (`formatStampErrors`). Any failure throws. */
export async function readStampErrors(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
  wait?: RateLimitWait,
): Promise<string> {
  const body = await getSiigoJson(
    `/v1/invoices/${encodeURIComponent(invoiceId)}/stamp/errors`,
    accessToken,
    partnerId,
    deadline,
    "los errores DIAN de la factura",
    wait,
  );
  return formatStampErrors(body);
}
