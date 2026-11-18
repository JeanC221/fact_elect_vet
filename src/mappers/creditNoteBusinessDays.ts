/** Business-day arithmetic of the credit-note queue alert (moved out of `creditNoteQueue.ts`, NC1). */

const COLOMBIA_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC-5, no DST
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole Bogotá calendar day index (days since epoch) of an instant. */
const bogotaDay = (d: Date): number => Math.floor((d.getTime() - COLOMBIA_OFFSET_MS) / DAY_MS);

/**
 * Mon–Fri days strictly after `from`'s Bogotá day, up to and including
 * `to`'s. Colombian public holidays are NOT excluded, on purpose: counting a
 * holiday as a business day can only make the alert fire EARLIER, never later
 * — the safe direction for an alert against silent over-declaration.
 */
export function businessDaysElapsed(from: Date, to: Date): number {
  const start = bogotaDay(from);
  const end = bogotaDay(to);
  let count = 0;
  for (let day = start + 1; day <= end; day++) {
    // Day 0 (1970-01-01) was a Thursday → (day + 4) % 7: 0 = Sunday, 6 = Saturday.
    const weekday = (day + 4) % 7;
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return count;
}
