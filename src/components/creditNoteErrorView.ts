import { ANNULMENT_EMIT_RULES, PARTIAL_CREDIT_NOTE_EMIT_RULES, creditNoteOutcome } from "@/mappers/auditEvent";
import { CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE, CREDIT_NOTE_RESPONSE_LOST_CODE, translateSiigoError, type TranslatedError } from "@/services/errorTranslator";

/**
 * T14 14.12 (H-08, H-09, M-23, M-26) — cómo se pinta el error de una anulación o de una nota crédito parcial.
 * Solo presentación: los textos del traductor y del servidor no se reescriben, se eligen y se envuelven. Qué
 * respuesta deja el resultado incierto lo decide la misma tabla que la auditoría (`creditNoteOutcome`).
 *
 * - `unknown`: la nota crédito puede existir ⇒ solo «Entendido, cerrar» (H-09).
 * - `conflict`: otro puesto tiene o ya cerró el documento ⇒ reintentar solo daría otro conflicto; igual, solo cerrar.
 * - `error`: no se creó nada; el formulario sigue y se puede corregir o reintentar.
 */
export type CreditNoteErrorKind = "unknown" | "conflict" | "error";

export interface CreditNoteErrorView {
  kind: CreditNoteErrorKind;
  title: string;
  body?: string;
  /** «Qué hacer ahora: …» */
  steps?: string;
  /** Texto del servidor o de Siigo, plegado. */
  detail?: string;
  detailLabel?: string;
}

/** Tras resultado incierto o conflicto el verbo se quita: el texto dice «no la vuelva a emitir». */
export function creditNoteErrorBlocksRetry(view: CreditNoteErrorView | null): boolean {
  return view !== null && view.kind !== "error";
}

const UNKNOWN_TITLE = "No sabemos si la nota crédito se creó";
/** «No la vuelva a emitir: revise en Siigo Nube o espere…» (el mensaje M.4 sin el título). */
const UNKNOWN_BODY = withoutTitle(CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE);
/** La traducción genérica habla de «emitir la factura» (M-23): en una nota crédito no se usa como título. */
const GENERIC_TRANSLATION = translateSiigoError(null).message;
const NOT_CREATED_TITLE = "No se pudo crear la nota crédito.";

function withoutTitle(message: string): string {
  return message.startsWith(`${UNKNOWN_TITLE}. `) ? message.slice(UNKNOWN_TITLE.length + 2) : message;
}

/** Incierto: el texto propio de la ruta si lo trae (dice qué revisar); si no, el M.4 y el texto crudo plegado. */
function unknownView(routeMessage: string | undefined, raw: string | undefined): CreditNoteErrorView {
  if (routeMessage) return { kind: "unknown", title: UNKNOWN_TITLE, body: routeMessage };
  return { kind: "unknown", title: UNKNOWN_TITLE, body: UNKNOWN_BODY, detail: raw, detailLabel: "Detalle técnico" };
}

/** Códigos inciertos de la anulación cuyo mensaje escribe la ruta (en español, dice qué revisar). */
const ANNULMENT_UNCERTAIN_ROUTE_MESSAGES: ReadonlySet<string> = new Set(["ambiguous_reconciliation", "reconciliation_truncated", "annulment_time_budget_exhausted"]);
/** 409 de la anulación por el claim: otro puesto anuló o hay una nota crédito en curso. */
const ANNULMENT_CLAIM_CONFLICTS: ReadonlySet<string> = new Set(["annulment_not_allowed", "annulment_blocked_by_credit_note"]);

/** Anulación (factura completa). `status`: HTTP de la respuesta (`undefined` = error del navegador antes de enviar). */
export function annulmentErrorView(te: TranslatedError, status: number | undefined): CreditNoteErrorView {
  if (te.code === CREDIT_NOTE_RESPONSE_LOST_CODE) {
    return {
      kind: "unknown",
      title: UNKNOWN_TITLE,
      body: withoutTitle(te.message),
      steps:
        "Cierre esta ventana. En 1 minuto la fila dirá «Anulada» o seguirá «Aceptada». Si sigue igual después de 5 minutos, avise a un administrador.",
    };
  }
  const serverText = te.detail ?? te.message;
  if (status !== undefined) {
    const outcome = creditNoteOutcome(ANNULMENT_EMIT_RULES, status, te.code);
    if (outcome === "uncertain") return unknownView(ANNULMENT_UNCERTAIN_ROUTE_MESSAGES.has(te.code) ? serverText : undefined, te.detail);
    if (ANNULMENT_CLAIM_CONFLICTS.has(te.code)) return { kind: "conflict", title: "No se puede anular esta factura ahora", body: serverText };
    // Rechazada por la ruta antes de Siigo: su mensaje (habla de la nota crédito) gana a la traducción genérica.
    if (outcome === "blocked" && te.message === GENERIC_TRANSLATION && te.detail) return { kind: "error", title: te.detail };
  }
  const title = te.message === GENERIC_TRANSLATION ? NOT_CREATED_TITLE : te.message;
  return te.detail && te.detail !== title ? { kind: "error", title, detail: te.detail, detailLabel: "Mensaje de Siigo (textual)" } : { kind: "error", title };
}

/** Códigos de la ruta parcial que son jerga técnica (M-26): rechazados antes de tocar Siigo. */
const PARTIAL_TECHNICAL_CODES: ReadonlySet<string> = new Set(["invalid_payload", "invalid_idempotency_key"]);
/** Inciertos de la parcial cuyo mensaje escribe la ruta. */
const PARTIAL_UNCERTAIN_ROUTE_MESSAGES: ReadonlySet<string> = new Set(["credit_note_unknown", "credit_note_time_budget_exhausted"]);

export interface PartialCreditNoteFailure {
  /** Sin respuesta utilizable: no se sabe si la nota crédito existe. */
  lost?: boolean;
  code?: string;
  /** HTTP de la respuesta, si la hubo. */
  status?: number;
  message: string;
  /** Error del navegador antes de enviar con texto técnico (p. ej. «no está lista para emitir (ready)»). */
  technical?: boolean;
}

/** Nota crédito parcial (C-19). */
export function partialCreditNoteErrorView(f: PartialCreditNoteFailure): CreditNoteErrorView {
  if (f.lost) return { kind: "unknown", title: UNKNOWN_TITLE, body: withoutTitle(f.message || CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE) };
  if (f.code === "credit_note_already_claimed") {
    return { kind: "conflict", title: "No se puede emitir esta nota crédito ahora", body: f.message };
  }
  if (f.status !== undefined && creditNoteOutcome(PARTIAL_CREDIT_NOTE_EMIT_RULES, f.status, f.code ?? null) === "uncertain") {
    return unknownView(f.code && PARTIAL_UNCERTAIN_ROUTE_MESSAGES.has(f.code) ? f.message : undefined, f.message);
  }
  if (f.technical || (f.code !== undefined && PARTIAL_TECHNICAL_CODES.has(f.code))) {
    return {
      kind: "error",
      title: "No se pudo emitir la nota crédito.",
      body: "No se envió nada a Siigo. Actualice la lista y vuelva a intentarlo.",
      detail: f.message,
      detailLabel: "Detalle técnico",
    };
  }
  return { kind: "error", title: f.message };
}
