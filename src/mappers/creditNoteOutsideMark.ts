import { z } from "zod";
import { UNHANDLED_EXCEPTION_CODE, type AuditDescriber, type AuditOutcome } from "@/mappers/auditEvent";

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
  if (status === 401) return "Su sesión terminó. Ingrese de nuevo.";
  if (status === 503) return `No se pudo ${action}: la base de datos no respondió. No se cambió nada; reintente.`;
  return `No se pudo ${action}. No se cambió nada; reintente.`;
}
