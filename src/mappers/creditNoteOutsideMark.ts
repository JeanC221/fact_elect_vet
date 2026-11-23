import { z } from "zod";
import { UNHANDLED_EXCEPTION_CODE, type AuditDescriber, type AuditOutcome } from "@/mappers/auditEvent";
import { creditNoteRowPolicy, type CreditNoteRowPolicyInput } from "@/mappers/creditNoteRowPolicy";
import { SESSION_AGAIN_HINT, SESSION_CLOSED_TITLE } from "@/mappers/uxPulido";

/**
 * «Ya la hice en Siigo» — a local note that a credit note Provet reports, whose invoice was made by hand in Siigo Nube
 * before the app (`outside_app`), was also issued there. Nothing is written to Provet or Siigo. Pure; the SQL is in
 * `creditNoteOutsideMarks.ts` and the table in `docs/sql/SQL_NC_hechas_en_siigo.sql`. Any session may mark or undo;
 * the audit keeps who (`withAudit`, from the session) and never the free-text Siigo number.
 */

/** Provet's own id: a positive integer without leading zeros, as in `credit_note_claims.provet_credit_note_id`. */
export const providerCreditNoteIdSchema = z.string().regex(/^[1-9][0-9]*$/, "Indique el número de la devolución de Provet.");

export const outsideMarkBodySchema = z
  .object({
    provetCreditNoteId: providerCreditNoteIdSchema,
    /** Optional, free text (≤ 40): the number the credit note got in Siigo. Blank = absent. */
    siigoNumber: z.string().trim().max(40, "El número de Siigo admite hasta 40 caracteres.").optional(),
  })
  .strict()
  .transform((b) => (b.siigoNumber ? b : { provetCreditNoteId: b.provetCreditNoteId }));

export type OutsideMarkBody = z.infer<typeof outsideMarkBodySchema>;

export interface MarkRow {
  marked_at: Date;
  marked_name: string | null;
  fresh: boolean;
}

export interface MarkOutcome {
  status: 200 | 404;
  body: Record<string, unknown>;
}

/** Already marked ⇒ 200 with the ORIGINAL time and person (two desks clicking is not an error). */
export function markOutcome(row: MarkRow | undefined): MarkOutcome {
  // Fail loudly: the upsert either wrote the row or found it; there is no delete path between the two statements.
  if (!row) throw new Error("marca: la fila no quedó guardada");
  return { status: 200, body: { markedAt: row.marked_at.toISOString(), markedBy: row.marked_name, alreadyMarked: !row.fresh } };
}

export const NOT_MARKED_MESSAGE = "Esta devolución no estaba marcada como hecha en Siigo: ya está en la lista.";

export function unmarkOutcome(deleted: boolean): MarkOutcome {
  return deleted ? { status: 200, body: { unmarked: true } } : { status: 404, body: { error: { code: "not_marked", message: NOT_MARKED_MESSAGE } } };
}

const asRecord = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function idOf(raw: unknown): string | null {
  const parsed = providerCreditNoteIdSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** The credit note goes in `related_id` (like `partial_credit_note.emit`); no `detail`: no name, no Siigo number. */
function describe(event: string, id: string | null, status: number | null, response: unknown, okCodes: [fresh: string, again: string], againField: string) {
  const base = { event, http_status: status, consultation_id: null as string | null, related_id: id };
  if (status === null) return { ...base, outcome: "uncertain" as AuditOutcome, code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200) return { ...base, outcome: "ok" as AuditOutcome, code: body[againField] === true ? okCodes[1] : okCodes[0] };
  const code = asRecord(body.error).code;
  const outcome: AuditOutcome = status >= 400 && status < 500 ? "blocked" : "failed";
  return { ...base, outcome, code: typeof code === "string" ? code : null };
}

export const describeOutsideMark: AuditDescriber = ({ request, status, response }) =>
  describe("credit_note.mark_outside", idOf(asRecord(request).provetCreditNoteId), status, response, ["marked", "already_marked"], "alreadyMarked");

export const describeOutsideUnmark: AuditDescriber = ({ query, status, response }) =>
  describe("credit_note.unmark_outside", idOf(query?.provetCreditNoteId), status, response, ["unmarked", "unmarked"], "never");

/** The server's Spanish message when it sent one; otherwise a human text by status. Never a raw code. */
export function outsideMarkFailureMessage(status: number | null, data: unknown, what: "marcar" | "deshacer"): string {
  const message = asRecord(asRecord(data).error).message;
  if (typeof message === "string" && message.trim()) return message;
  const action = what === "marcar" ? "marcar la devolución como hecha en Siigo" : "volver a poner la devolución en la lista";
  if (status === null) return `No se pudo ${action}: sin conexión con el servidor. No se cambió nada; reintente.`;
  if (status === 401) return `${SESSION_CLOSED_TITLE}. ${SESSION_AGAIN_HINT}`;
  if (status === 503) return `No se pudo ${action}: la base de datos no respondió. No se cambió nada; reintente.`;
  return `No se pudo ${action}. No se cambió nada; reintente.`;
}

export interface OutsideMarkDialogCopy {
  reason: "outside_app" | "credit" | "unknown";
  consequence: string;
  /** Asks for the Siigo number prominently (decision 4); `null` keeps the plain optional field. */
  numberHint: string | null;
}

const UNCHECKED = "Esta devolución dejará de aparecer en la lista. La app no puede comprobarlo: queda guardado quién la marcó y cuándo.";
const CONFIRM = "confirme que la nota crédito de esta devolución ya está hecha en Siigo Nube.";

/**
 * NP5 (plan NP §10, decisions 3 and 4) — the dialog's text by WHY the row is done outside the app, from the same policy
 * the row uses. Says nothing about the receipt (K-P4 unanswered). New texts approved by Jean on 2026-11-21 (NP7
 * registers them in `TEXTOS.md`). A row the app issues (contado) never offers the mark: asking for its text is a bug.
 */
export function outsideMarkDialogCopy(item: CreditNoteRowPolicyInput): OutsideMarkDialogCopy {
  const policy = creditNoteRowPolicy(item);
  if (!policy.markOutside) throw new Error(`«Ya la hice en Siigo» no aplica a una fila en estado ${item.state}`);
  if (policy.modeBlock === null) {
    return { reason: "outside_app", consequence: "Esta devolución dejará de aparecer en la lista. La app no puede comprobar que la nota crédito exista en Siigo: queda guardado quién la marcó y cuándo.", numberHint: null };
  }
  const why = policy.modeBlock === "credit" ? "La factura se emitió a crédito" : "No se pudo confirmar cómo se emitió esta factura";
  return {
    reason: policy.modeBlock,
    consequence: `${why}: ${CONFIRM} ${UNCHECKED}`,
    numberHint: "Anótelo si lo tiene a mano: así se encuentra la nota en Siigo si hay que revisarla.",
  };
}
