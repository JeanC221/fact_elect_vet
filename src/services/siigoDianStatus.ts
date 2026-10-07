import { SiigoApiError } from "@/services/siigoApi";
import { siigoApiBaseUrl } from "@/services/siigoConfig";
import { fetchWithTimeout, HttpTimeoutError, type Deadline } from "@/services/httpTimeout";
import {
  getInvoiceBody,
  lookupTimeoutError,
  lookupTimeoutMs,
  readJson,
  ReconciliationBudgetExhaustedError,
} from "@/services/invoiceReconciliation";
import { formatStampErrors, type DianStampRead } from "@/mappers/dianStatus";

/**
 * Task 11.5 — raw readers of the DIAN `stamp` and of `/stamp/errors`
 * (docs/AUDIT_REPORT.md §10.2-C). Pure I/O, NO decision: `decideDianTransition`
 * (11.4) decides. Only a 404 is an answer ("Siigo no lo encuentra", never
 * "borrado"); a 429/401/5xx, a timeout, an exhausted deadline or an unreadable
 * body THROW — they are never read as "absent". Siigo's status is not leaked
 * into the returned value.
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

/** GET {path} → JSON; same transport rules as `getInvoiceBody` (min(30 s, time left), status-less timeout). */
async function getJson(
  path: string,
  accessToken: string,
  partnerId: string,
  deadline: Deadline | undefined,
  subject: string,
): Promise<unknown> {
  const what = `leer ${subject}`;
  const timeoutMs = lookupTimeoutMs(deadline);
  if (timeoutMs <= 0) throw new ReconciliationBudgetExhaustedError(what);
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${siigoApiBaseUrl()}${path}`,
      { headers: { "Partner-Id": partnerId, Authorization: `Bearer ${accessToken}` } },
      timeoutMs,
    );
  } catch (err) {
    if (err instanceof HttpTimeoutError) throw lookupTimeoutError(timeoutMs, what);
    throw new SiigoApiError("service_unavailable", `No se pudo leer ${subject} en Siigo.`);
  }
  if (!res.ok) {
    throw new SiigoApiError("default", `No se pudo leer ${subject} (HTTP ${res.status}).`, res.status);
  }
  return readJson(res, timeoutMs, what);
}

/** `GET /v1/invoices/{id}` → its `stamp`. 404 → `not_found`; anything else that fails throws. */
export async function readInvoiceStamp(
  invoiceId: string,
  accessToken: string,
  partnerId: string,
  deadline?: Deadline,
): Promise<StampReadResult> {
  let body: unknown;
  try {
    body = await getInvoiceBody(invoiceId, accessToken, partnerId, deadline, "el estado DIAN de la factura");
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
): Promise<StampReadResult> {
  let body: unknown;
  try {
    body = await getJson(
      `/v1/credit-notes/${encodeURIComponent(creditNoteId)}`,
      accessToken,
      partnerId,
      deadline,
      "el estado DIAN de la nota crédito",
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
): Promise<string> {
  const body = await getJson(
    `/v1/invoices/${encodeURIComponent(invoiceId)}/stamp/errors`,
    accessToken,
    partnerId,
    deadline,
    "los errores DIAN de la factura",
  );
  return formatStampErrors(body);
}
