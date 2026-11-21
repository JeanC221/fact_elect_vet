import { documentKeySchema, isDraftKey, consultationKeySchema } from "@/mappers/documentKey";

/**
 * Plan V, V2.5 (`docs/PLAN_VENTAS_MOSTRADOR.md` §3, M-4) — how a queue row key (D-1/D-1b) is written on screen
 * and in messages, and how the queue search finds it. Pure; no network. The key itself never changes: this only
 * decides the words. Only a Finalized invoice number (11 digits) is a real number; a draft key and a
 * consultation-without-invoice key are display-only and say so; a bare id (a row or an audit event written
 * before V2.2) keeps the old «consulta #id» wording instead of passing for an invoice number.
 */

const NON_DIGITS = /[^0-9]/g;

/** Column / title text of a row: the number as is (no «#»), or a short honest label for the two display-only keys. */
export function documentNumberLabel(key: string): string {
  if (documentKeySchema.safeParse(key).success) return key;
  if (isDraftKey(key)) return `Borrador ${key.slice("borrador-".length)}`;
  if (consultationKeySchema.safeParse(key).success) return `Consulta ${key.slice("consulta-".length)} · sin factura`;
  return key;
}

/** The phrase messages use: «factura 11260004512» instead of «consulta #…». */
export function documentRefText(key: string): string {
  if (documentKeySchema.safeParse(key).success) return `factura ${key}`;
  if (isDraftKey(key)) return `borrador ${key.slice("borrador-".length)} de Provet`;
  if (consultationKeySchema.safeParse(key).success) return `consulta ${key.slice("consulta-".length)} (sin factura finalizada)`;
  return `consulta #${key}`;
}

/** Same phrase with a capital, for a row heading in the admin panels: «Factura 11260004512». */
export function documentRefTitle(key: string): string {
  const text = documentRefText(key);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Digits of what was typed or pasted («#1126-0004 512» ⇒ «11260004512»). Empty when it has none. */
export function normalizeSearchNumber(text: string): string {
  return text.replace(NON_DIGITS, "");
}

/** Exact-match filter text (audit): a pasted number («#1126-0004 512») becomes its digits; anything else (a legacy id, a key) goes as typed. */
export function normalizeDocumentFilter(text: string): string {
  const typed = text.trim();
  return /^#?[0-9][0-9.\-\s]*$/.test(typed) ? normalizeSearchNumber(typed) : typed;
}

export interface SearchableRow {
  id: string;
  clientName: string;
  clientDoc: string;
  patientName: string;
}

/** Queue search: client, document, patient and the invoice number (a stretch of it, pasted with «#», dots or spaces). */
export function matchesDocumentSearch(row: SearchableRow, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  if (row.clientName.toLowerCase().includes(q) || row.patientName.toLowerCase().includes(q)) return true;
  if (row.clientDoc.toLowerCase().includes(q) || row.id.toLowerCase().includes(q)) return true;
  const digits = normalizeSearchNumber(q);
  if (digits === "") return false;
  return row.id.includes(digits) || normalizeSearchNumber(row.clientDoc).includes(digits);
}
