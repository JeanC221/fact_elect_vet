import { z } from "zod";
import { isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";

/**
 * Plan V, V0.1 (`docs/PLAN_VENTAS_MOSTRADOR.md` §2, D-1/D-2) — the key of a queue row and of every claim.
 *
 * D-1: the key is Provet's `invoice_number` of the Finalized invoice, verbatim. Measured in production
 * 2026-11-20 (H-3): 11 ASCII digits, `invoice_prefix` empty, department 1, 0 repeated; credit notes share the
 * format. It is stored in the existing `consultation_id` text columns, which are NOT renamed.
 * A draft has no number: its row uses `borrador-<Provet invoice id>`, only to be shown under «Otras»; it never
 * reaches claims, locks or emission (`assertEmittableKey`).
 *
 * D-2: the row keeps `consultationId` (null on a counter sale) and Provet's `invoiceId` apart; this key does
 * not replace them for the reads that need them.
 *
 * Pure and fail-loud: nothing here trims, pads or falls back to the consultation id. A Finalized invoice whose
 * number is not 11 digits throws instead of getting some other key.
 */

const DOCUMENT_KEY_RE = /^[0-9]{11}$/;
const PROVET_ID_RE = /^[1-9][0-9]*$/;
const DRAFT_PREFIX = "borrador-";
const DRAFT_KEY_RE = /^borrador-[1-9][0-9]*$/;
const CONSULTATION_PREFIX = "consulta-";
const CONSULTATION_KEY_RE = /^consulta-[1-9][0-9]*$/;
const PROVET_INVOICE_DRAFT = "0";

export class DocumentKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DocumentKeyError";
  }
}

/** The Provet invoice number: the emittable key. A JS number is refused (it would drop leading zeros). */
export const documentKeySchema = z
  .string()
  .regex(DOCUMENT_KEY_RE, "El número de factura de Provet debe tener 11 dígitos.")
  .brand<"DocumentKey">();
export type DocumentKey = z.infer<typeof documentKeySchema>;

/** Display-only key of a Provet draft (no number yet). */
export const draftKeySchema = z
  .string()
  .regex(DRAFT_KEY_RE, "Clave de borrador inválida.")
  .brand<"DraftKey">();
export type DraftKey = z.infer<typeof draftKeySchema>;

/**
 * V2.2 (Jean, 2026-11-20) — display-only key of a consultation that has no live invoice in Provet yet
 * (Provet creates it when the consultation is finalized) or more than one non-Finalized one (no choice is
 * made). Like a draft, it never reaches claims, locks or emission.
 */
export const consultationKeySchema = z
  .string()
  .regex(CONSULTATION_KEY_RE, "Clave de consulta sin factura inválida.")
  .brand<"ConsultationKey">();
export type ConsultationKey = z.infer<typeof consultationKeySchema>;

/** Any queue row id: a Finalized invoice number, a draft key or a consultation-without-invoice key. Never a bare consultation id. */
export const queueRowKeySchema = z.union([documentKeySchema, draftKeySchema, consultationKeySchema]);
export type QueueRowKey = DocumentKey | DraftKey | ConsultationKey;

export function draftKey(invoiceId: string | number): DraftKey {
  const id = String(invoiceId);
  if (!PROVET_ID_RE.test(id)) {
    throw new DocumentKeyError(`Id de factura de Provet inválido para un borrador: «${id}».`);
  }
  return draftKeySchema.parse(`${DRAFT_PREFIX}${id}`);
}

export function consultationKey(consultationId: string | number): ConsultationKey {
  const id = String(consultationId);
  if (!PROVET_ID_RE.test(id)) throw new DocumentKeyError(`Id de consulta de Provet inválido: «${id}».`);
  return consultationKeySchema.parse(`${CONSULTATION_PREFIX}${id}`);
}

export function isDraftKey(key: string): key is DraftKey {
  return draftKeySchema.safeParse(key).success;
}

/** Throws a Spanish message when `raw` is not an 11-digit Provet invoice number (e.g. a consultation id). */
export function parseDocumentKey(raw: unknown): DocumentKey {
  const parsed = documentKeySchema.safeParse(raw);
  if (!parsed.success) {
    throw new DocumentKeyError(
      `«${String(raw)}» no es un número de factura de Provet (11 dígitos). No se puede usar como clave.`,
    );
  }
  return parsed.data;
}

export interface InvoiceKeySource {
  id: string;
  status: string;
  invoice_number: string | null;
}

/**
 * Key of the queue row built from a Provet invoice.
 * - Finalized (3) ⇒ its `invoice_number`, or throws when missing / malformed (never a fallback key).
 * - Draft (0) ⇒ `borrador-<id>`, even if Provet already shows a number.
 * - Any other status (Sent, Open, Invoicing, Voided) ⇒ throws: those invoices do not become rows here.
 */
export function rowKeyFromInvoice(invoice: InvoiceKeySource): QueueRowKey {
  if (isFinalizedProvetInvoice(invoice)) {
    const parsed = documentKeySchema.safeParse(invoice.invoice_number);
    if (!parsed.success) {
      throw new DocumentKeyError(
        `La factura de Provet ${invoice.id} está finalizada pero su número («${invoice.invoice_number ?? ""}») ` +
          "no tiene 11 dígitos. Revise la factura en Provet.",
      );
    }
    return parsed.data;
  }
  if (invoice.status.trim() === PROVET_INVOICE_DRAFT) return draftKey(invoice.id);
  throw new DocumentKeyError(
    `La factura de Provet ${invoice.id} tiene un estado («${invoice.status}») que no entra a la cola.`,
  );
}

/** Gate before claims, locks and emission: only a Finalized invoice number passes; a draft or a consultation key never does. */
export function assertEmittableKey(key: string): DocumentKey {
  if (isDraftKey(key)) {
    throw new DocumentKeyError("Un borrador de Provet no tiene número de factura: no se puede emitir.");
  }
  if (consultationKeySchema.safeParse(key).success) {
    throw new DocumentKeyError("Una consulta sin factura finalizada en Provet no tiene número de factura: no se puede emitir.");
  }
  return parseDocumentKey(key);
}
