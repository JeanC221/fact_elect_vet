import { provetInvoiceRawSchema, type ProvetInvoiceRaw } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";
import type { Deadline } from "./httpTimeout";
import { provetGetJson, ProvetApiError, requireBaseUrl } from "./provetRequest";

/**
 * V8.3 — the most originals one credit-note queue read fetches one by one.
 * Design value, not a Provet limit: `/invoice/` is documented at 60/min and the
 * queue's Provet side is cached 30 s (`creditNoteQueueCache`), so 10 reads at
 * most twice a minute stay at a third of it, beside the consultation queue's
 * own `/invoice/` reads. Above it the read fails loudly (never a partial set).
 */
export const MAX_ORIGINAL_INVOICE_READS = 10;

/** A Provet primary key: digits only, so it can never change the request path. */
const INVOICE_ID = /^[0-9]+$/;

/**
 * V8.3 — `GET /invoice/{id}/` for each id, in series, validated with the same
 * `provetInvoiceRawSchema` as the list reads (passthrough, fail-loud on a
 * credit note without its link, V8.2).
 *
 * Why one by one: a counter sale's credit note carries no `original_consultation`
 * (H-14: 0 of 23), Provet ignores `credit_note_original_invoice__is|in`
 * (EVIDENCIA §2.14) and `/invoice/?id__in` was never measured — if Provet
 * ignored it, `fetchByIds` would page through the whole `/invoice/` table.
 * The detail read is the one V8.1 used on production (110 calls, 0 × 429).
 *
 * Ids are trimmed, blanks dropped and deduped; an empty set makes no call.
 * A 404 leaves that id out (the caller shows its credit note as unresolved);
 * any other failure, or a record whose id is not the one asked, fails the whole
 * read. The transport (timeouts, 429, metrics) is `provetGetJson`, shared with
 * the list reads.
 */
export async function fetchInvoicesByIdOneByOne(
  ids: ReadonlyArray<string | null | undefined>,
  token: string,
  deadline?: Deadline,
): Promise<ProvetInvoiceRaw[]> {
  const unique = Array.from(new Set(ids.map((id) => (id ?? "").trim()).filter((id) => id.length > 0)));
  const bad = unique.find((id) => !INVOICE_ID.test(id));
  if (bad !== undefined) {
    throw new ProvetApiError("invalid_invoice_id", `El id de factura de Provet «${bad}» no es numérico; no se consultó.`);
  }
  if (unique.length > MAX_ORIGINAL_INVOICE_READS) {
    throw new ProvetApiError(
      "original_invoice_reads_too_many",
      `Hay ${unique.length} facturas originales de notas crédito por leer una a una en Provet (tope ${MAX_ORIGINAL_INVOICE_READS}). ` +
        "No se armó la cola de notas crédito para no agotar el límite de Provet; avise a soporte.",
    );
  }
  const out: ProvetInvoiceRaw[] = [];
  for (const id of unique) {
    const body = await provetGetJson(`${requireBaseUrl()}/invoice/${id}/`, "/invoice/", token, deadline, { notFoundAsNull: true });
    if (body === null) continue;
    const parsed = provetInvoiceRawSchema.safeParse(body);
    if (!parsed.success || (extractId(parsed.data.url) ?? parsed.data.id) !== id) {
      throw new ProvetApiError("parse_failed", `Respuesta de Provet /invoice/${id}/ con formato inesperado.`);
    }
    out.push(parsed.data);
  }
  return out;
}
