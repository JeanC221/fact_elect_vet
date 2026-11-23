import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { bogotaDay, businessDayDeadline } from "@/mappers/creditNoteBusinessDays";
import { formatCOP } from "@/mappers/consultationQueue";

export { creditNoteStateNote } from "@/mappers/creditNoteRowPolicy";

/**
 * Pure presentation of the «Notas crédito pendientes» tab: the deadline date (#7), the short
 * state note (#6), the original invoice's date (#5) and the age of the list (#9). No decision about WHAT is pending
 * lives here: that is `creditNoteQueue.ts`.
 */

const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"] as const;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;
const COLOMBIA_OFFSET_MS = 5 * 60 * 60 * 1000;

/** UTC getters over the instant shifted to Bogotá (UTC-5, no DST): the calendar fields of the Bogotá day. */
const bogotaFields = (d: Date) => new Date(d.getTime() - COLOMBIA_OFFSET_MS);

/** #7 — «Vence mar 24-nov» / «Vence hoy» / «Venció mar 17-nov». `null` without a readable date (the badge already says so). */
export function creditNoteDueLabel(item: Pick<CreditNoteQueueItem, "detectedAt">, threshold: number, now: Date): string | null {
  if (item.detectedAt === null) return null;
  const detected = new Date(item.detectedAt);
  if (Number.isNaN(detected.getTime())) return null;
  const due = businessDayDeadline(detected, threshold);
  const dueDay = bogotaDay(due);
  const today = bogotaDay(now);
  if (dueDay === today) return "Vence hoy";
  const f = bogotaFields(due);
  return `${dueDay < today ? "Venció" : "Vence"} ${WEEKDAYS[f.getUTCDay()]} ${f.getUTCDate()}-${MONTHS[f.getUTCMonth()]}`;
}

/** #5 — «12-nov-2026», the Bogotá day of the original invoice. `null` when unknown or unreadable. */
export function originDateLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const f = bogotaFields(d);
  return `${f.getUTCDate()}-${MONTHS[f.getUTCMonth()]}-${f.getUTCFullYear()}`;
}

/** #9 — «Actualizado hace 2 min». A clock ahead of the load never shows a negative age. */
export function refreshAgeLabel(loadedAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - loadedAt) / 60_000);
  if (minutes < 1) return "Actualizado hace unos segundos";
  if (minutes < 60) return `Actualizado hace ${minutes} min`;
  return `Actualizado hace ${Math.floor(minutes / 60)} h`;
}

/** «− $ 35.000» (the value the credit note takes off the invoice). */
export function creditNoteAmount(totalCents: number | null): string | null {
  return totalCents === null ? null : `− ${formatCOP(totalCents / 100).replace("$", "$ ")}`;
}
