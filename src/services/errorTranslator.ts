import { SiigoApiError } from "./siigoApi";
import { SiigoConfigError } from "./siigoConfig";
import { UnmappedPaymentMethodError } from "@/mappers/catalogMapping";
import { EmptyConsultationError, MissingEmissionSettingError, UnmappedItemError } from "@/mappers/provetToSiigo";
import { MissingCreditNoteSettingError } from "@/mappers/creditNote";
import { IncompleteCustomerNameError } from "@/mappers/customerNormalizer";
import { MissingCustomerAddressError } from "@/mappers/customerAddress";

/** Action the user can take to resolve the error. */
export type QuickAction =
  | "edit_identification"
  | "edit_payments"
  | "edit_email"
  | "auto_retry"
  | "save_draft"
  | "none";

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
      "No se pudo determinar la ciudad del cliente y no hay una ciudad por defecto. Pida a un administrador que configure la ciudad por defecto en Ajustes → Mapeo de Catálogo, o elija la ciudad del cliente.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  invalid_total_payments: {
    message:
      "Siigo calculó un total distinto al de los pagos: es una diferencia de redondeo entre la app y Siigo. No se creó ninguna factura. Avise al administrador; no hay nada que corregir en los pagos.",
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
      "Un código o ID enviado no existe en Siigo (producto, forma de pago, vendedor o tipo de documento). Verifique el mapeo de catálogos en Ajustes.",
    severity: "error",
    quickAction: "none",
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
      "El parámetro enviado (forma de pago, vendedor, etc.) está inactivo en Siigo Nube. Actívelo o use otro.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  customer_settings: {
    message:
      "El cliente no tiene contactos creados en su perfil de Siigo Nube. Cree un contacto para este cliente o verifique que tenga correo electrónico.",
    severity: "error",
    quickAction: "edit_email",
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
    message: "El formato de los datos enviados no es válido. Contacte soporte técnico si persiste.",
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
    // The server now reconciles this against Siigo before surfacing it, so by
    // the time the staff member sees it the document has been confirmed absent
    // and a retry has already failed too.
    message:
      "Siigo falló de forma inesperada y, tras verificar, la factura no llegó a generarse. " +
      "Intente nuevamente en unos minutos; si persiste, contacte a soporteapi@siigo.com.",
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
    // One text for the three causes (no time to retry, to reconcile, or to read
    // the detail); the error detail says whether the invoice already exists.
    message:
      "No quedó tiempo para confirmar el resultado en Siigo; la consulta quedó bloqueada. El detalle dice si la factura ya existe: no la reemita, revísela en Siigo Nube.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  emission_unverified: {
    // Task 6.3. The POST failed ambiguously and the lookup that should have
    // settled it failed too: the claim is parked in `unknown`, never retry blindly.
    message:
      "Siigo falló y no se pudo verificar si la factura se creó. La consulta quedó bloqueada: revise en Siigo Nube si la factura existe antes de liberarla.",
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
      "Se agotó el tiempo antes de que Siigo confirmara la nota crédito. Quedó bloqueada: verifíquela en Siigo Nube y resuélvala en Emisiones Bloqueadas antes de reintentar.",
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
      "Falta configurar el tipo de comprobante (Nota Crédito) de Siigo. Vaya a Ajustes → Mapeo de Catálogo y sincronice/seleccione el valor antes de anular.",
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
      "Hay líneas cuyo código de Siigo no está en el mapeo guardado. Mapee el ítem en Ajustes → Mapeo de catálogos y recargue la consulta. No se envió nada a Siigo.",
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
      "El Partner-Id configurado para Siigo no es válido (nombre del software, 3 a 100 letras o números, sin espacios). Avise al administrador para corregir SIIGO_PARTNER_ID. No se envió nada a Siigo.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  header_required: {
    // Siigo rejected the request for a missing required header (e.g. Partner-Id).
    message:
      "Siigo rechazó la petición por falta de una cabecera obligatoria (Partner-Id). Avise al administrador; reintentar no lo soluciona.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  siigo_base_url_conflict: {
    // 10.2. SIIGO_API_BASE_URL and SIIGO_BASE_URL differ: refused before any request.
    message:
      "La configuración de la URL de Siigo es contradictoria (SIIGO_API_BASE_URL y SIIGO_BASE_URL difieren). Avise al administrador. No se envió nada a Siigo.",
    severity: "error",
    quickAction: "none",
    retryable: false,
  },
  catalog_truncated: {
    // 10.18. Catalog paging hit the page cap; the sync is incomplete and is not saved.
    message:
      "El catálogo de Siigo es más grande de lo que la app puede leer de una vez, así que la sincronización quedó incompleta. Avise al administrador.",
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
      "La autenticación con Siigo falló. Verifique las credenciales en Configuración e intente nuevamente.",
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
  if (error instanceof UnmappedItemError) {
    // 10.10 — the message names each line and the fix (Ajustes → Mapeo); nothing reached Siigo.
    return {
      code: "unmapped_item",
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
    // The server already produced a precise, staff-facing Spanish message for
    // this one (which invoice blocked the emission, or why the previous
    // attempt could not be confirmed). Replacing it with a table entry would
    // surface the generic "verifique los datos e intente nuevamente" — advice
    // to do exactly the wrong thing when the consultation is already invoiced.
    if (
      error.code === "consultation_already_claimed" ||
      error.code === "annulment_not_allowed" ||
      error.code === "annulment_blocked_by_credit_note" ||
      // Task 11.10 — the route says why (Draft, Rejected or unreadable) and what to do.
      error.code === "source_not_accepted" ||
      // Task 10.14 — the stored emission mode: "reload the page" / "check Ajustes", never "verify the data".
      error.code === "emission_mode_mismatch" ||
      error.code === "config_corrupt"
    ) {
      return {
        code: error.code,
        message: error.message,
        severity: "warning",
        quickAction: "none",
        retryable: false,
      };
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