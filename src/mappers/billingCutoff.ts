import { z } from "zod";
import type { ProvetStatus } from "@/mappers/consultationQueue";

/**
 * F.2 (`docs/AUDIT_REPORT.md` §19.2-A) — the billing cutoff rule. Pure: the
 * cutoff (`app_settings.billing_start_at`, F.1) and the row come in, nothing is
 * read here.
 *
 * The moment a sale closed is Provet's `invoice.invoice_date` (EVIDENCIA §2.15:
 * date AND time with offset, equal to the consultation's close in #16471 and
 * never before the draft nor after `modified` in 50/50). Not guaranteed
 * immutable after finalizing (R-F1), only the best field there is.
 *
 * - `after`   — finalized at or after the cutoff: the app may bill it.
 * - `before`  — finalized earlier: made by hand in Siigo Nube; never offered.
 * - `unknown` — no usable date: never offered either (fail closed).
 */
export type BillingCutoffClass = "before" | "after" | "unknown";

/**
 * Explicit offset required: a naive «2026-10-20T15:43:38» would be read in the
 * server's zone (UTC on Vercel), five hours off. A date without a time cannot
 * be placed against a cutoff that has one. Zod also rejects impossible dates
 * (`2026-02-30`), which `Date.parse` would silently roll over.
 */
const instant = z.string().datetime({ offset: true });

/** Provet's raw `invoice_date` → UTC ISO, or `null` when absent or not a full instant. */
export function parseFinalizedAt(raw: unknown): string | null {
  const parsed = instant.safeParse(typeof raw === "string" ? raw.trim() : raw);
  if (!parsed.success) return null;
  const ms = Date.parse(parsed.data);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Inclusive: an invoice finalized exactly at the cutoff instant is the app's. */
export function classifyFinalizedAt(finalizedAt: string | null | undefined, cutoff: Date): BillingCutoffClass {
  if (Number.isNaN(cutoff.getTime())) throw new RangeError("Fecha de corte inválida.");
  const normalized = parseFinalizedAt(finalizedAt);
  if (normalized === null) return "unknown";
  return Date.parse(normalized) >= cutoff.getTime() ? "after" : "before";
}

/**
 * The class of one queue row. `null` = the rule does not apply:
 * - no cutoff saved (Pruebas keeps today's behaviour; Producción is refused at
 *   emission by F.3, not here);
 * - the Provet invoice is not Finalized (Draft/Open/Voided are already not a
 *   closed sale, and their `invoice_date` is an editable business date).
 * A Finalized row without `finalizedAt` (cached before F.2) is `unknown`.
 */
export function rowCutoffClass(
  row: { provetStatus: ProvetStatus; finalizedAt?: string | null },
  cutoff: Date | null,
): BillingCutoffClass | null {
  if (cutoff === null || row.provetStatus !== "closed") return null;
  return classifyFinalizedAt(row.finalizedAt ?? null, cutoff);
}
