import type { QuickEditFormValues } from "@/mappers/consultationQueue";

/**
 * Plan UX · UX2 (F-05, P-UX2 default) — the drawer's form differs from the one the panel opened with (Provet's, plus the late default fill). Closing then asks
 * before discarding. Pure, O(fields). Not an emission guard: it only decides whether closing needs a confirmation.
 */
export function differsFromProvet(typed: QuickEditFormValues, provet: QuickEditFormValues): boolean {
  const keys = new Set([...Object.keys(typed), ...Object.keys(provet)]) as Set<keyof QuickEditFormValues>;
  for (const k of keys) if (typed[k] !== provet[k]) return true;
  return false;
}
