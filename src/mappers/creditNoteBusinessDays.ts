/** Business-day arithmetic of the credit-note queue alert (moved out of `creditNoteQueue.ts`, NC1). */

const COLOMBIA_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC-5, no DST
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole Bogotá calendar day index (days since epoch) of an instant. */
export const bogotaDay = (d: Date): number => Math.floor((d.getTime() - COLOMBIA_OFFSET_MS) / DAY_MS);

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

/**
 * #7 — the Bogotá day (as Bogotá midnight) on which `businessDaysElapsed(from, day)` first reaches `threshold`: the day
 * a pending credit note turns `overdue`. Same Mon–Fri rule and the same no-holidays choice as above, so the date shown
 * never disagrees with the alert.
 */
export function businessDayDeadline(from: Date, threshold: number): Date {
  if (!Number.isInteger(threshold) || threshold < 1) throw new RangeError("El plazo en días hábiles debe ser un entero positivo.");
  let day = bogotaDay(from);
  for (let count = 0; count < threshold; ) {
    day++;
    const weekday = (day + 4) % 7;
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return new Date(day * DAY_MS + COLOMBIA_OFFSET_MS);
}
