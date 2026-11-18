import type { ProvetInvoiceRaw } from "@/schemas/provetApi";
import { isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";
import { classifyFinalizedAt, parseFinalizedAt } from "@/mappers/billingCutoff";

/**
 * Plan NC · NC1 (H-1) — a credit note whose consultation was invoiced BY HAND
 * in Siigo Nube, before the app's start (`app_settings.billing_start_at`).
 * The app never emitted that invoice (no `invoice_claims` row) and never can
 * (the consultation is «Anterior al inicio»), so «facture primero» is an
 * instruction nobody can follow.
 *
 * `ordinary` = the non-credit invoices of the consultation. Fail closed: it only
 * answers `true` when EVERY one of them is Finalized (status 3) with a readable `invoice_date`
 * strictly before the start. No start saved, no ordinary invoice, a draft, an
 * unreadable date or a single invoice after the start ⇒ `false`, and the
 * queue behaves exactly as before.
 */
export function isInvoicedBeforeAppStart(
  ordinary: readonly ProvetInvoiceRaw[],
  billingStart: Date | null | undefined,
): boolean {
  if (!billingStart) return false;
  if (ordinary.length === 0) return false;
  return ordinary.every((i) => {
    if (!isFinalizedProvetInvoice(i)) return false;
    const finalizedAt = parseFinalizedAt((i as unknown as Record<string, unknown>).invoice_date);
    return classifyFinalizedAt(finalizedAt, billingStart) === "before";
  });
}

export const OUTSIDE_APP_MESSAGE = (consultationId: string): string =>
  `La factura de la consulta #${consultationId} es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí.`;
