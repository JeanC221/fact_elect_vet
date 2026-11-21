import { z } from "zod";
import { formatClaimAge } from "@/mappers/invoiceClaimsAdmin";
import { creditModeBlockView } from "@/mappers/creditModeView";

/**
 * Pure layer behind the admin "Anulaciones sin reconciliar" panel (H-14) —
 * same split as `invoiceClaimsAdmin.ts`: parsing and wording live here so
 * they run under the node-environment Vitest suite (no jsdom in this repo);
 * the `.tsx` component only renders and calls fetch.
 *
 * This panel is read-only by design (design confirmed with Jean,
 * `prompt_sesion_13.md`): a candidate here means Provet has a credit note
 * whose consultation still has a local invoice that is not `Annulled`. There
 * is no action to take from this screen — resolving it means running the
 * existing credit-note flow or updating `invoices.status` by hand, either of
 * which makes the row disappear from GET /api/annulment-detector on its own.
 */

export const annulmentCandidateWireSchema = z.object({
  consultationId: z.string().min(1),
  localInvoiceId: z.string().min(1),
  provetCreditNoteId: z.string().min(1),
  detectedAt: z.string().nullable(),
  /** NP6 — stored mode of the local invoice (`invoices.payment_mode`, normalized by the server). Required: absent ⇒ unreadable. */
  invoicePaymentMode: z.enum(["contado", "credito", "unknown"]),
});

export const annulmentDetectorResponseSchema = z.object({
  candidates: z.array(annulmentCandidateWireSchema),
  count: z.number().int().nonnegative(),
  meta: z.object({ syncWindowDays: z.number().int().positive() }),
});

export type AnnulmentCandidateWire = z.infer<typeof annulmentCandidateWireSchema>;

export interface ParsedAnnulmentDetectorResponse {
  candidates: AnnulmentCandidateWire[];
  syncWindowDays: number;
}

/**
 * Parse a GET /api/annulment-detector body.
 *
 * Returns null rather than throwing so the component can show "no se pudo
 * leer la lista" instead of rendering a partially-trusted table — same
 * null-vs-[] distinction `parseClaimsResponse` makes, and for the same
 * reason: an empty list and an unreadable response must never look identical
 * to the admin reading it.
 */
export function parseAnnulmentDetectorResponse(raw: unknown): ParsedAnnulmentDetectorResponse | null {
  const parsed = annulmentDetectorResponseSchema.safeParse(raw);
  if (!parsed.success) return null;
  return { candidates: parsed.data.candidates, syncWindowDays: parsed.data.meta.syncWindowDays };
}

/**
 * Human-readable "detected X ago", or a fallback when Provet omitted
 * `modified` entirely. Reuses `formatClaimAge`'s ISO-string formatting
 * (`invoiceClaimsAdmin.ts`) rather than reimplementing it — the only
 * difference here is the `null` case, which that function's callers never
 * had to handle.
 */
export function formatDetectedAge(detectedAt: string | null, now: Date = new Date()): string {
  if (detectedAt === null) return "fecha desconocida";
  return formatClaimAge(detectedAt, now);
}

/**
 * Plan NP · NP6 (H8) — badge and «Qué hacer» of one candidate, from ITS invoice's stored mode. Only `contado` is annulled
 * from the Historial; `credito` and `unknown` are annulled in Siigo Nube (the server answers 409 `credit_mode_invoice`),
 * so their text never sends anyone to the «Anular» button. Reuses the approved texts of `creditModeView.ts`.
 */
export function annulmentCandidateView(c: Pick<AnnulmentCandidateWire, "invoicePaymentMode">): { badge: string; whatToDo: string } {
  const block = creditModeBlockView(c.invoicePaymentMode === "unknown" ? null : c.invoicePaymentMode);
  if (!block) {
    return {
      badge: "Falta anular",
      whatToDo: "anúlela desde el historial (botón «Anular»). Si ya la anuló en Siigo Nube, el aviso se va solo en la próxima revisión.",
    };
  }
  return { badge: block.label, whatToDo: block.annulShort };
}
