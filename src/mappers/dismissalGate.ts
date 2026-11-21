import type { QueueDismissalInput } from "@/mappers/queueDismissal";

/**
 * Plan V · V3.3 (`docs/PLAN_VENTAS_MOSTRADOR.md` P3, D-4) — the server never
 * emits an invoice someone marked «Ya está en Siigo», whatever tab or PC sends
 * the POST. Pure: the errors and texts of the guard in `POST /api/invoices`
 * and the rule of which claim forbids a dismissal in `POST /api/queue-dismissals`.
 * The SQL (and the per-invoice lock both sides take) lives in
 * `src/services/queueDismissals.ts`.
 */

export type DismissalGateCode = "queue_row_dismissed" | "database_unavailable";

/** Answered by `POST /api/invoices` as `{ error: { code, message } }` with `status`. */
export class DismissalGateError extends Error {
  constructor(
    readonly code: DismissalGateCode,
    readonly status: 409 | 503,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "DismissalGateError";
  }
}

/** The invoice is dismissed: 409, nothing sent to Siigo; «Volver a la lista» undoes it. */
export function dismissedEmissionError(documentKey: string, dismissal: QueueDismissalInput): DismissalGateError {
  const name = dismissal.name?.trim();
  return new DismissalGateError(
    "queue_row_dismissed",
    409,
    `La factura N.º ${documentKey} fue descartada («Ya está en Siigo»)${name ? ` por ${name}` : ""}. No se envió nada a Siigo. ` +
      "Si debe emitirse desde la app, primero use «Volver a la lista».",
  );
}

/**
 * The dismissal could not be read: 503, never read as «not dismissed» (fail
 * loudly). True before and after the claim: the route releases a held claim
 * on this error, and nothing reached Siigo either way.
 */
export function dismissalCheckUnavailableError(cause: unknown): DismissalGateError {
  return new DismissalGateError(
    "database_unavailable",
    503,
    "No se pudo verificar si la factura fue descartada: la base de datos no respondió. No se envió la factura a Siigo; puede reintentar.",
    { cause },
  );
}

/**
 * A claim forbids «Ya está en Siigo» unless it is `annulled` (the app's
 * invoice was voided: billing it again, by hand too, is legitimate). Any
 * other status, a future one included, blocks: the app emitted, is emitting
 * or annulling, or may have emitted (`unknown`) that invoice.
 */
export function claimBlocksDismissal(status: string): boolean {
  return status !== "annulled";
}

const CLAIMED_MESSAGES: Readonly<Record<string, string>> = {
  emitted: "La app ya emitió esta factura en Siigo: no se puede descartar.",
  pending: "Otro puesto está emitiendo o anulando esta factura en este momento: no se puede descartar. Espere y revise la cola.",
  annulling: "Otro puesto está emitiendo o anulando esta factura en este momento: no se puede descartar. Espere y revise la cola.",
};
const UNCONFIRMED_MESSAGE =
  "Esta factura tiene una emisión sin confirmar desde la app: un administrador debe verificarla en Siigo Nube antes de descartarla.";

/** `POST /api/queue-dismissals` refused by a claim: 409 `queue_row_claimed`, one text per status. */
export function dismissBlockedOutcome(status: string): { status: 409; body: { error: { code: "queue_row_claimed"; message: string } } } {
  return { status: 409, body: { error: { code: "queue_row_claimed", message: CLAIMED_MESSAGES[status] ?? UNCONFIRMED_MESSAGE } } };
}
