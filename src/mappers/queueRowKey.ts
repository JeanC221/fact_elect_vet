import type { ProvetInvoiceRaw } from "@/schemas/provetApi";
import { extractId } from "@/mappers/provetToQueue";
import { isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";
import {
  consultationKey,
  draftKey,
  DocumentKeyError,
  rowKeyFromInvoice,
  type QueueRowKey,
} from "@/mappers/documentKey";

/**
 * Plan V, V2.2 (`docs/PLAN_VENTAS_MOSTRADOR.md` §2, D-1/D-2) — which key a consultation row of the queue
 * carries, and the two Provet ids kept beside it.
 *
 * - `id`: the `invoice_number` of the consultation's ONE Finalized ordinary invoice (D-1), verbatim.
 *   Not finalized yet ⇒ a display-only key: `borrador-<invoice id>` when there is exactly one live
 *   non-Finalized invoice, `consulta-<id>` when there is none (Provet creates it on finalizing) or more than
 *   one (no choice is made). Neither ever reaches claims or emission (`assertEmittableKey`).
 * - `consultationId` / `invoiceId` (D-2): Provet's ids for the reads that need them. `invoiceId` is null
 *   only on a `consulta-<id>` row.
 *
 * Candidates are ordinary invoices (`credit_note` false) linked by `consultation`; Voided (99) ones are not
 * the consultation's sale and are ignored (Jean, 2026-11-20).
 *
 * Two Finalized invoices for one consultation THROW (`DocumentKeyError`, both numbers named): V2.1 measured
 * 0 such cases (117 + 42 consultations, M11), so there is no guard for it (evidence gate 3), but the key
 * never picks one. Same for a Finalized invoice whose number is not 11 digits (`rowKeyFromInvoice`).
 *
 * Pure. `invoicesByConsultation` is built once per queue (O(n)); `consultationRowRef` reads one group.
 */

export interface QueueRowRef {
  id: QueueRowKey;
  consultationId: string | null;
  invoiceId: string | null;
}

const PROVET_INVOICE_VOIDED = "99";

const invoiceIdOf = (inv: ProvetInvoiceRaw): string => extractId(inv.url) ?? inv.id;

/** Every invoice whose `consultation` names the key, in arrival order. Credit notes (consultation null) fall out. */
export function invoicesByConsultation(invoices: readonly ProvetInvoiceRaw[]): Map<string, ProvetInvoiceRaw[]> {
  const out = new Map<string, ProvetInvoiceRaw[]>();
  for (const inv of invoices) {
    const cid = extractId(inv.consultation);
    if (!cid) continue;
    const list = out.get(cid);
    if (list) list.push(inv);
    else out.set(cid, [inv]);
  }
  return out;
}

export function consultationRowRef(
  consultationId: string,
  invoices: readonly ProvetInvoiceRaw[] = [],
): QueueRowRef {
  const live = invoices.filter((inv) => !inv.credit_note && inv.status.trim() !== PROVET_INVOICE_VOIDED);
  const finalized = live.filter(isFinalizedProvetInvoice);
  if (finalized.length > 1) {
    throw new DocumentKeyError(
      `La consulta ${consultationId} tiene ${finalized.length} facturas finalizadas en Provet ` +
        `(${finalized.map((inv) => inv.invoice_number ?? `id ${inv.id}`).join(", ")}). ` +
        "No se elige una: revise la consulta en Provet.",
    );
  }
  if (finalized.length === 1) {
    const inv = finalized[0];
    return { id: rowKeyFromInvoice(inv), consultationId, invoiceId: invoiceIdOf(inv) };
  }
  if (live.length === 1) {
    const invoiceId = invoiceIdOf(live[0]);
    return { id: draftKey(invoiceId), consultationId, invoiceId };
  }
  return { id: consultationKey(consultationId), consultationId, invoiceId: null };
}
