import type { InvoicePaymentMode } from "@/mappers/paymentMode";

/**
 * Cajón «Facturar»: qué dice el aviso de una nota crédito parcial hecha en Provet, según quién la emite.
 * Contado: la app, desde «Notas crédito» (texto de siempre). Crédito: la app NO la emite (`creditModeBlock.ts`); se hace en
 * Siigo Nube y se marca «Ya la hice en Siigo». Modo sin leer: neutro, no afirma quién la emite. Pura.
 */
export function partialCreditNoteAlertText(mode: InvoicePaymentMode | undefined): string {
  const first = "Se emite la factura ordinaria (arriba) por su valor completo; ";
  const last = " Confirme abajo antes de emitir.";
  if (mode === "contado") return `${first}la nota crédito se emite después, aparte, desde «Notas crédito pendientes».${last}`;
  if (mode === "credito") return `${first}la nota crédito de la devolución se hace después en Siigo Nube con el área que corresponde, y se marca «Ya la hice en Siigo» en la pestaña «Notas crédito».${last}`;
  return `${first}la nota crédito de la devolución se gestiona después desde la pestaña «Notas crédito».${last}`;
}
