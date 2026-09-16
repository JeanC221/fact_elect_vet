import { z } from "zod";
import { formatClaimAge } from "@/mappers/invoiceClaimsAdmin";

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
