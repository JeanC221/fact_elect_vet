import { SiigoApiError } from "./siigoApi";
import { SiigoConfigError } from "./siigoConfig";
import { UnmappedPaymentMethodError } from "@/mappers/catalogMapping";
import { EmptyConsultationError, MissingEmissionSettingError, MissingGiftTaxBaseError, UnmappedItemError } from "@/mappers/provetToSiigo";
import { NegativeLineError } from "@/mappers/siigoLineErrors";
import { MissingCreditNoteSettingError } from "@/mappers/creditNote";
import { IncompleteCustomerNameError } from "@/mappers/customerNormalizer";
import { MissingCustomerAddressError } from "@/mappers/customerAddress";
import { DIRECT_EMISSION_DISABLED_CODE, DIRECT_NOT_ELIGIBLE_CODE } from "./directEmission";
import { translateEmissionSettingError } from "./emissionSettingErrors";

/** Action the user can take to resolve the error. */
export type QuickAction = "edit_identification" | "edit_payments" | "edit_email" | "auto_retry" | "save_draft" | "reload" | "none";

/** Visual severity for the error banner. */
export type ErrorSeverity = "error" | "warning";

/** Structured translation of a Siigo/DIAN error for the UI layer. */
export interface TranslatedError {
  code: string;
  message: string;
  detail?: string;
  severity: ErrorSeverity;
  quickAction: QuickAction;
  retryable: boolean;
}

interface TranslationEntry {
  message: string;
  severity: ErrorSeverity;
  quickAction: QuickAction;
  retryable: boolean;
}

/**
 * M.4 (§16.3-C) — the answer to an emission never arrived, or arrived without
 * saying whether the document exists. The only safe reading is "unknown": the
 * button stays off and the queue is re-read, because Siigo may have created it.
 */
export const EMISSION_OUTCOME_UNKNOWN_MESSAGE =
  "No sabemos si la factura se creó. No la vuelva a emitir: la cola mostrará el resultado en unos segundos.";
export const CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE =
  "No sabemos si la nota crédito se creó. No la vuelva a emitir: revise en Siigo Nube o espere unos segundos a que se actualicen las listas.";

/** Codes the browser itself raises when no usable answer came back (see `lostResponseError`). */
export const EMISSION_RESPONSE_LOST_CODE = "emission_response_lost";
export const CREDIT_NOTE_RESPONSE_LOST_CODE = "credit_note_response_lost";

/**
 * Invoice codes after which «Emitir Factura» must stay off for that consultation
 * until a verified poll says what became of it. `consultation_already_claimed`
 * is here too: another puesto holds or already used the claim, so a second try
 * can only fail (its server message says which case it is).
 */
const EMISSION_HOLD_CODES: ReadonlySet<string> = new Set([
  EMISSION_RESPONSE_LOST_CODE,
  "emission_unverified",
  "emission_time_budget_exhausted",
  "consultation_already_claimed",
  // F-03 — Siigo created it (2xx) and the answer was unreadable: never offer a second emission.
  "emission_created_unreadable",
]);

export function holdsEmission(code: string): boolean {
  return EMISSION_HOLD_CODES.has(code);
}

/** The server's message is the §16.3-C text; a detail would replace it in the drawer. */
export function showsOutcomeUnknownText(code: string): boolean {
  return code === EMISSION_RESPONSE_LOST_CODE || code === "emission_unverified" || code === "emission_time_budget_exhausted";
}

/** What a fetch that rejected or answered without the server's JSON says about the document. */
export function lostResponseError(kind: "invoice" | "credit_note", status?: number): SiigoApiError {
  return kind === "invoice"
    ? new SiigoApiError(EMISSION_RESPONSE_LOST_CODE, EMISSION_OUTCOME_UNKNOWN_MESSAGE, status)
    : new SiigoApiError(CREDIT_NOTE_RESPONSE_LOST_CODE, CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE, status);
}

/**
 * Run an emission POST; a network failure (offline, reset, the platform killing
 * the function mid-answer) becomes `lostResponseError` instead of a raw
 * `TypeError: Failed to fetch`.
 */
export async function sendOrLost<T>(kind: "invoice" | "credit_note", send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch {
    throw lostResponseError(kind);
  }
}

/**
 * The error for a non-2xx answer. A 5xx without the server's JSON (a platform
 * 502/504 page) says nothing about whether the document was created, so it is
 * `lostResponseError`; any other answer keeps the server's code and message.
 */
export function failureError(
  kind: "invoice" | "credit_note",
  status: number,
  data: { error?: { code?: string; message?: string } } | null,
  fallbackMessage: string,
): SiigoApiError {
  if (data === null && status >= 500) return lostResponseError(kind, status);
  return new SiigoApiError(data?.error?.code ?? "default", data?.error?.message ?? fallbackMessage, status);
}

/** A 409 from a credit-note route: another PC holds or already closed that claim, so this PC's queue is stale (M.9). */
export function isClaimConflict(error: unknown): boolean {
  return error instanceof SiigoApiError && error.status === 409;
}

/** Verified polls (after the failure) that must complete before a held consultation is offered again. */
export const HOLD_VERIFIED_POLLS = 2;

/**
 * One completed poll with a trusted `queueState`. The poll in flight when the
 * failure happened may have started before the claim existed, so it does not
 * count: the second completed one necessarily started afterwards (polls never overlap).
 */
export function advanceEmissionHolds(holds: ReadonlyMap<string, number>): ReadonlyMap<string, number> {
  if (holds.size === 0) return holds;
  const next = new Map<string, number>();
  for (const [id, polls] of holds) if (polls + 1 < HOLD_VERIFIED_POLLS) next.set(id, polls + 1);
  return next;
}

/** Spanish user-facing messages per Siigo/DIAN error code (no raw traces to UI). */
const ERROR_TRANSLATIONS: Record<string, TranslationEntry> = {
  invalid_identification: {
    message:
      "El tipo o el número de identificación del cliente no es válido para la DIAN. Revise que el número corresponda al tipo de documento elegido, corríjalo y reintente.",
    severity: "error",
    quickAction: "edit_identification",
    retryable: false,
  },
  bad_dv: {
    message:
      "El dígito de verificación no corresponde al NIT. Corrija el NIT o su dígito (ej. 900123456-8) y reintente.",
    severity: "error",
    quickAction: "edit_identification",
    retryable: false,
  },
  ambiguous_nit: {
    message:
      "El NIT es ambiguo: no se sabe cuál es el dígito de verificación. Escríbalo con guion antes del dígito (ej. 900123456-8) y reintente.",
    severity: "error",
    quickAction: "edit_identification",
    retryable: false,
  },
  unsupported_id_type: {
    message:
      "El tipo de documento del cliente no está soportado para facturar. Elija otro tipo de documento en la identificación del cliente y reintente.",
    severity: "error",
    quickAction: "edit_identification",
    retryable: false,
  },
  missing_city: {
    message:
      "No se pudo determinar la ciudad del cliente y no hay una ciudad por defecto. Pida a un administrador que configure la ciudad por defecto en Ajustes → Catálogo, o elija la ciudad del cliente.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  invalid_total_payments: {
    message:
      "Siigo calculó un total distinto al de los pagos: es una diferencia de redondeo entre la app y Siigo. No se creó ninguna factura. Avise a Administración; no hay nada que corregir en los pagos.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  parameter_required: {
    message:
      "Falta un campo obligatorio (ej. correo o dirección). Complete el campo y reintente.",
    severity: "error",
    quickAction: "edit_email",
    retryable: false,
  },
  invalid_reference: {
    message:
      "Siigo no encontró algo de lo enviado. Si es el cliente: debe existir y estar activo en Siigo Nube; revíselo allá, recargue la cola y vuelva a emitir. Si no, verifique el mapeo de catálogos en Ajustes (producto, forma de pago, vendedor o tipo de documento).",
    severity: "error",
    quickAction: "reload",
    retryable: false,
  },
  invalid_date: {
    message:
      "La fecha de la factura es inválida. Para facturación electrónica debe ser la fecha actual (no puede ser anterior).",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  invalid_payment: {
    message:
      "La forma de pago enviada no es válida para este tipo de comprobante. Verifique el mapeo de métodos de pago.",
    severity: "error",
    quickAction: "edit_payments",
    retryable: false,
  },
  parameter_inactive: {
    message:
      "Algo de lo enviado está inactivo en Siigo Nube (forma de pago, vendedor o el cliente, que debe estar activo). Actívelo allá, recargue la cola y vuelva a emitir, o use otro.",
    severity: "error",
    quickAction: "reload",
    retryable: false,
  },
  customer_settings: {
    message:
      "El cliente no tiene contactos con correo en Siigo Nube. Agréguele uno en Siigo Nube, recargue la cola y vuelva a emitir.",
    severity: "error",
    quickAction: "reload",
    retryable: false,
  },
  invalid_email: {
    message: "El correo electrónico del cliente no tiene un formato válido.",
    severity: "error",
    quickAction: "edit_email",
    retryable: false,
  },
  document_settings: {
    message:
      "Falta configuración en el tipo de comprobante en Siigo Nube (vendedor por ítem, decimales, numeración, etc.). Revise Configuración → Transacciones → Facturas.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  invalid_payload: {
    message: "El formato de los datos enviados no es válido. Contacte a Administración si persiste.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  invalid_value: {
    message:
      "Un valor enviado no es válido para el producto. Verifique en Siigo → Inventario que la unidad de medida del producto admita decimales si la cantidad tiene decimales, o revise el mapeo de ese ítem en Ajustes.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  invalid_document: {
    message:
      "El XML de la factura electrónica solo está disponible una vez que la factura fue aceptada por la DIAN (con CUFE). El PDF sí puede descargarse mientras esté en borrador.",
    severity: "warning",
    quickAction: "none",
    retryable: false,
  },
  unhandled_error: {
    // The server reconciles this against Siigo first: the document is confirmed absent and a retry failed too.
    message:
      "Siigo falló de forma inesperada y, tras verificar, la factura no llegó a generarse. " +
      "Intente nuevamente en unos minutos; si persiste, avise a soporte técnico.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  ambiguous_reconciliation: {
    message:
      "Se encontró más de una factura para esta consulta en Siigo. Revise cuál es la correcta y anule la sobrante con una nota crédito.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  reconciliation_truncated: {
    // C-7. NOT the same message as ambiguous_reconciliation: here nothing was
    // found, but the search gave up before reaching the end of the listing —
    // absence is unconfirmed, not contradicted. retryable: false on purpose,
    // same reasoning as ambiguous_reconciliation: a blind retry could stamp a
    // genuine duplicate at the DIAN.
    message:
      "No se pudo confirmar si la factura ya existe en Siigo: la verificación se detuvo antes de revisar todo el listado. " +
      "Revise manualmente en Siigo Nube antes de reintentar.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  emission_time_budget_exhausted: {
    // Task 1.5 / 10.19. The claim is parked in `unknown`: a blind retry is exactly
    // what must not happen, so retryable: false like reconciliation_truncated.
    // M.4: reception sees the §16.3-C text; the server's own message (does the
    // invoice already exist?) stays in `detail`.
    message: EMISSION_OUTCOME_UNKNOWN_MESSAGE,
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  emission_unverified: {
    // Task 6.3. The POST failed ambiguously and the lookup that should have
    // settled it failed too: the claim is parked in `unknown`, never retry blindly.
    message: EMISSION_OUTCOME_UNKNOWN_MESSAGE,
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  emission_not_started_time_budget: {
    // Task 1.5. Refused before the claim and before any POST: nothing exists
    // at Siigo, so a manual retry is safe.
    message: "No se envió la factura a Siigo por falta de tiempo en la petición. No se creó nada; puede reintentar.",
    severity: "warning",
    quickAction: "none",
    retryable: false,
  },
  annulment_time_budget_exhausted: {
    // Task 1.6. The annulment claim stays `annulling`: retrying blindly could
    // void the invoice twice, so retryable: false.
    message:
      "Siigo falló al emitir la nota crédito y no quedó tiempo para verificarla. La anulación quedó bloqueada: revise en Siigo Nube si la nota crédito existe antes de liberarla.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  credit_note_time_budget_exhausted: {
    // Task 1.6. Partial credit note parked in `unknown`: never retry blindly.
    message:
      "Se agotó el tiempo antes de que Siigo confirmara la nota crédito. Quedó bloqueada: verifíquela en Siigo Nube y resuélvala en Ajustes → Herramientas → Emisiones bloqueadas antes de reintentar.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  credit_note_not_started_time_budget: {
    // Task 1.6. Refused before the claim and before any POST: a manual retry is safe.
    message: "No se envió la nota crédito a Siigo por falta de tiempo en la petición. No se creó nada; puede reintentar.",
    severity: "warning",
    quickAction: "none",
    retryable: false,
  },
  annulment_invoice_mismatch: {
    // Task 12.2. The credit note targeted an invoice other than the one this
    // consultation emitted. Refused before the claim moved and before any POST.
    message:
      "La factura que intenta anular no es la factura vigente de esta consulta. No se envió nada a Siigo; recargue el historial y anule desde la factura correcta.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  credit_note_source_unverified: {
    // Task 12.4. The stamped invoice did not have the documented shape or its
    // line arithmetic: nothing is mirrored from a document the app cannot read
    // with certainty. Refused before the claim; retrying gives the same answer.
    message:
      "No se pudo verificar la factura en Siigo para armar la nota crédito. No se envió nada y la factura no quedó bloqueada. Emita la nota crédito manualmente en Siigo Nube.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  credit_note_source_mismatch: {
    // Task 12.4. Σ items / payments / total of the stamped invoice disagree to
    // the cent. Never "fixed": the credit note is issued by hand.
    message:
      "La factura en Siigo no cuadra (ítems, pagos y total no coinciden). No se envió nada y la factura no quedó bloqueada. Emita la nota crédito manualmente en Siigo Nube.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  credit_note_source_unavailable: {
    // Task 12.4. The invoice could not be read; nothing was claimed or sent.
    // Neutral on retrying: a 404 repeats; the route's own message says which.
    message: "No se pudo leer la factura en Siigo para armar la nota crédito. No se envió nada y la factura no quedó bloqueada.",
    severity: "warning",
    quickAction: "none",
    retryable: false,
  },
  credit_note_settings_unavailable: {
    // Task 12.4. The NC document type could not be read from the server store.
    message: "No se pudo leer la configuración de la nota crédito. No se envió nada; puede reintentar.",
    severity: "warning",
    quickAction: "none",
    retryable: false,
  },
  missing_credit_note_document_type: {
    // Task 12.4. Server-side twin of MissingCreditNoteSettingError (same remedy).
    message:
      "Falta configurar el tipo de comprobante (Nota Crédito) de Siigo. Pida a un administrador que abra Ajustes → Catálogo y sincronice/seleccione el valor antes de anular.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  queue_time_budget_exhausted: {
    // Task 2.7. Read-only poll: nothing was written, the next poll retries.
    message:
      "Provet tardó demasiado en responder y no se pudo actualizar la cola. No se modificó nada; se reintentará en el próximo sondeo.",
    severity: "warning",
    quickAction: "none",
    retryable: false,
  },
  unmapped_item: {
    // 10.10/10.12. Server-side twin of UnmappedItemError; the detail names the lines.
    message:
      "Hay líneas cuyo código de Siigo no está en el mapeo guardado. Mapee el ítem en Ajustes → Catálogo y recargue la consulta. No se envió nada a Siigo.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  item_taxes_mismatch: {
    // 10.12. Taxes sent differ from the saved mapping; nothing reached Siigo.
    message:
      "Los impuestos de alguna línea no coinciden con el mapeo guardado. Recargue la consulta; si el impuesto cambió en Siigo, sincronice y guarde el mapeo en Ajustes. No se envió nada a Siigo.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  invalid_partner_id: {
    // 10.5. SIIGO_PARTNER_ID is not a valid Partner-Id header (3–100 alphanumerics).
    message:
      "El Partner-Id configurado para Siigo no es válido (nombre del software, 3 a 100 letras o números, sin espacios). Avise a soporte técnico. No se envió nada a Siigo.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  header_required: {
    // Siigo rejected the request for a missing required header (e.g. Partner-Id).
    message:
      "Siigo rechazó la petición por falta de una cabecera obligatoria (Partner-Id). Avise a Administración; reintentar no lo soluciona.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  siigo_base_url_conflict: {
    // 10.2. SIIGO_API_BASE_URL and SIIGO_BASE_URL differ: refused before any request.
    message:
      "La configuración de la URL de Siigo es contradictoria (dos direcciones distintas). Avise a soporte técnico. No se envió nada a Siigo.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  catalog_truncated: {
    // 10.18. Catalog paging hit the page cap; the sync is incomplete and is not saved.
    message:
      "El catálogo de Siigo es más grande de lo que la app puede leer de una vez, así que la sincronización quedó incompleta. Avise a Administración.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  requests_limit: {
    // 10.7/10.19: the server already waited what the deadline allowed; nothing retries on its own.
    message: "Siigo está recibiendo demasiadas peticiones y no pudo atender esta. Espere un minuto y vuelva a intentarlo.",
    severity: "warning",
    quickAction: "none",
    retryable: true,
  },
  service_unavailable: {
    message:
      "El servicio de Siigo/DIAN no respondió tras varios intentos. NO se puede confirmar si la factura alcanzó a generarse: verifíquelo en Siigo Nube antes de reintentar, para no emitir un documento duplicado ante la DIAN.",
    severity: "warning",
    quickAction: "save_draft",
    retryable: true,
  },
  auth_failed: {
    message:
      "Siigo no aceptó las llaves del servidor. Avise a soporte técnico; no se envió nada.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
};

const DEFAULT_TRANSLATION: TranslationEntry = {
  message: "No se pudo emitir la factura. Verifique los datos e intente nuevamente.",
  severity: "error",
  quickAction: "none",
  retryable: false,
};

/** Translate any emission failure into a structured Spanish error for the UI. */
export function translateSiigoError(error: unknown): TranslatedError {
  if (error instanceof UnmappedPaymentMethodError) {
    return {
      code: "unmapped_payment",
      message: error.message,
      severity: "error",
      quickAction: "edit_payments",
      retryable: false,
    };
  }
  if (error instanceof MissingEmissionSettingError) {
    return {
      code: `missing_${error.setting}`,
      message: error.message,
      severity: "error",
      quickAction: "none",
      retryable: false,
    };
  }

  if (error instanceof EmptyConsultationError) {
    // The message already states the exact remedy in Spanish; a table entry
    // would replace it with generic "verifique los datos" advice.
    return {
      code: "empty_consultation",
      message: error.message,
      severity: "error",
      quickAction: error.reason === "no_fallback_configured" ? "edit_payments" : "none",
      retryable: false,
    };
  }
  if (error instanceof UnmappedItemError || error instanceof MissingGiftTaxBaseError || error instanceof NegativeLineError) {
    // 10.10 / H-18 / 2026-12-17 — the message names the line and the fix; nothing reached Siigo.
    return {
      code: error instanceof UnmappedItemError ? "unmapped_item" : error instanceof NegativeLineError ? "negative_line" : "gift_tax_base_missing",
      message: error.message,
      severity: "error",
      quickAction: "none",
      retryable: false,
    };
  }
  if (error instanceof IncompleteCustomerNameError) {
    // Task 9.11 — the message already says what to write; the drawer holds the name fields.
    return {
      code: "incomplete_customer_name",
      message: error.message,
      severity: "error",
      quickAction: "edit_identification",
      retryable: false,
    };
  }
  if (error instanceof MissingCustomerAddressError) {
    // Task 9.10 — street or city missing; the message says where to fix it.
    return {
      code: error.field === "city" ? "missing_city" : "missing_address",
      message: error.message,
      severity: "error",
      quickAction: "edit_identification",
      retryable: false,
    };
  }
  if (error instanceof MissingCreditNoteSettingError) {
    return {
      code: "missing_credit_note_document_type",
      message: error.message,
      severity: "error",
      quickAction: "none",
      retryable: false,
    };
  }
  if (error instanceof SiigoConfigError) {
    const entry = ERROR_TRANSLATIONS[error.code] ?? DEFAULT_TRANSLATION;
    return { code: error.code, detail: error.message, ...entry };
  }
  if (error instanceof SiigoApiError) {
    const stale = translateEmissionSettingError(error);
    if (stale) return stale;
    // The server already produced a precise, staff-facing Spanish message for
    // this one (which invoice blocked the emission, or why the previous
    // attempt could not be confirmed). Replacing it with a table entry would
    // surface the generic "verifique los datos e intente nuevamente" — advice
    // to do exactly the wrong thing when the consultation is already invoiced.
    if (
      error.code === "consultation_already_claimed" ||
      error.code === "customer_id_only_disabled" || // CE6 — «recargue»: the drawer rebuilds the full body
      // F-03 — the document exists (2xx, unreadable body): the server names its id and says not to re-emit.
      error.code === "emission_created_unreadable" ||
      error.code === "annulment_created_unreadable" ||
      error.code === "credit_note_created_unreadable" ||
      // F-05 — Provet sent no total with VAT: «revísela en Provet Cloud», never «verify the data».
      error.code === "provet_total_missing" ||
      // M.4 — raised in the browser; the message is already the whole explanation.
      error.code === EMISSION_RESPONSE_LOST_CODE ||
      error.code === CREDIT_NOTE_RESPONSE_LOST_CODE ||
      error.code === "annulment_not_allowed" ||
      error.code === "annulment_blocked_by_credit_note" ||
      // Task 11.10 — the route says why (Draft, Rejected or unreadable) and what to do.
      error.code === "source_not_accepted" ||
      // Task 10.14 — the stored emission mode: "reload the page" / "check Ajustes", never "verify the data".
      error.code === "emission_mode_mismatch" ||
      error.code === "config_corrupt" ||
      // F.3 — the billing cutoff: "bill it in Siigo Nube" / "an admin sets it in Ajustes", never "retry".
      error.code === "billing_start_missing" ||
      error.code === "before_billing_start" ||
      error.code === "settings_missing" ||
      // F.8a — «check Siigo Nube first»; the drawer's dialog (F.8) answers it before this text shows.
      error.code === "external_invoice_match" ||
      // F.8 — more hand-made FVs than one confirmation carries: «revise en Siigo Nube y avise».
      error.code === "external_invoice_match_too_many" ||
      // E.2 — the direct button refused before anything was read: «use Revisar», never «verify the data».
      error.code === DIRECT_EMISSION_DISABLED_CODE ||
      error.code === DIRECT_NOT_ELIGIBLE_CODE
    ) {
      return {
        code: error.code,
        message: error.message,
        severity: "warning",
        quickAction: "none",
        retryable: false,
      };
    }
    // F.8 — the live Siigo search could not be trusted: the server's text («reintente»), and the button stays.
    if (error.code === "external_check_unavailable") {
      return { code: error.code, message: error.message, severity: "warning", quickAction: "none", retryable: true };
    }
    const entry = ERROR_TRANSLATIONS[error.code] ?? DEFAULT_TRANSLATION;
    return { code: error.code, detail: error.message, ...entry };
  }
  const detail = error instanceof Error ? error.message : undefined;
  return { code: "default", detail, ...DEFAULT_TRANSLATION };
}

/** Whether the error code is transient and supports automatic retry. */
export function isRetryable(code: string): boolean {
  return code === "requests_limit" || code === "service_unavailable";
}

/**
 * Exponential backoff delay in ms: 1s × 2^attempt, capped at 16s, plus 0–500ms jitter.
 * Returns -1 when attempt >= maxRetries (signal to stop retrying).
 */
export function calculateBackoff(attempt: number, maxRetries = 5): number {
  if (attempt >= maxRetries) return -1;
  return Math.round(
    Math.min(1000 * Math.pow(2, attempt), 16000) + Math.random() * 500,
  );
}

/** Options for retryWithBackoff. */
export interface RetryOptions {
  maxRetries: number;
  /** Retryable codes that must still fail at once (e.g. `requests_limit` on an emission the server already retried). */
  nonRetryableCodes?: readonly string[];
  onRetry?: (attempt: number, delayMs: number) => void;
}

/**
 * Tasks 10.9 / 10.24 — codes the emission routes wait out on the server
 * when the request budget allows it (bounded 429 wait, 10.7 / 10.24). The
 * browser passes them as `nonRetryableCodes` for the invoice and the full
 * annulment: a client retry would only stack more POSTs on a quota Siigo
 * already refused. Trade-off: a 429 the server had no time to wait out is
 * also shown without a retry.
 */
export const SERVER_RETRIED_CODES: readonly string[] = ["requests_limit"];

const sleep = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));

/**
 * Retry an async operation with exponential backoff for transient Siigo errors.
 * Only retries when the thrown error is a SiigoApiError with a retryable code.
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  opts: RetryOptions,
): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      const code = err instanceof SiigoApiError ? err.code : "default";
      if (!isRetryable(code) || opts.nonRetryableCodes?.includes(code)) throw err;
      const delay = calculateBackoff(attempt, opts.maxRetries);
      if (delay < 0) throw err;
      opts.onRetry?.(attempt + 1, delay);
      await sleep(delay);
      attempt++;
    }
  }
}