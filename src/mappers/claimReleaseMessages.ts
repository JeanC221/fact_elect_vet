/**
 * M.3 — the admin-unblock refusals worded once for both claim routes (`/api/invoice-claims`,
 * `/api/credit-note-claims`), so the wording cannot drift between them. Pure.
 */

/** «hace N minutos», for an age the database computed in whole minutes. */
export function minutesAgo(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 1) return "hace menos de un minuto";
  return minutes === 1 ? "hace 1 minuto" : `hace ${minutes} minutos`;
}

/**
 * `claim_may_be_in_flight`. Invoices have a reconciler that will settle the attempt on its own; partial
 * credit notes do not (Q5 of §16.6), so their wording sends the admin to Siigo Nube instead.
 */
export function inFlightMessage(minutesSinceStart: number, windowMinutes: number, kind: "invoice" | "credit_note"): string {
  const then =
    kind === "invoice"
      ? `Espere a que pasen ${windowMinutes} minutos; después, la revisión automática comprobará en Siigo si se creó.`
      : `Espere a que pasen ${windowMinutes} minutos y compruebe en Siigo Nube si la nota crédito se creó antes de desbloquearla.`;
  return (
    `Esta emisión puede seguir en curso (empezó ${minutesAgo(minutesSinceStart)}). ${then} ` +
    "Desbloquearla ahora permitiría emitir el mismo documento dos veces."
  );
}

/** `claim_not_proven_absent` (invoices only: Q1 of §16.6). */
export const NOT_PROVEN_ABSENT_MESSAGE =
  "Todavía no se ha comprobado que esta factura no exista en Siigo. La revisión automática la busca cada hora: " +
  "cuando dos búsquedas con al menos 10 minutos de diferencia no la encuentren, se podrá desbloquear. " +
  "Si la factura aparece en Siigo Nube, no la desbloquee: ya está emitida.";
