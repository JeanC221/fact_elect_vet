import type { CreditNoteQueueItem, CreditNoteQueueState } from "@/mappers/creditNoteQueue";
import { bogotaDay, businessDayDeadline } from "@/mappers/creditNoteBusinessDays";
import { formatCOP } from "@/mappers/consultationQueue";
import { creditNoteRowPolicy } from "@/mappers/creditNoteRowPolicy";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";

export { creditNoteStateNote } from "@/mappers/creditNoteRowPolicy";

/**
 * Pure presentation of the «Notas crédito pendientes» tab: the header counts (#4), the deadline date (#7), the short
 * state note (#6), the original invoice's date (#5) and the age of the list (#9). No decision about WHAT is pending
 * lives here: that is `creditNoteQueue.ts`.
 */

export type SummaryTone = "danger" | "ok" | "warn" | "neutral";
export interface SummaryChip {
  key: "overdue" | "ready" | "credit" | "needs_invoice" | "outside_app" | "review";
  label: string;
  tone: SummaryTone;
}

const REVIEW_STATES: readonly CreditNoteQueueState[] = ["invoice_blocked", "full_reversal", "invalid", "in_progress", "unknown", "rejected"];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * #4 / NP4 — counts by what the person has to do; what a row offers comes from `creditNoteRowPolicy` (H7): «listas» are
 * only rows the app can issue, a row on credit (partial or total) has its own chip, one not confirmed goes to «por revisar».
 * «Listas» is always shown when there are rows: «0 listas» is information.
 */
export function creditNoteQueueSummary(
  all: readonly Pick<CreditNoteQueueItem, "state" | "message" | "alert" | "outsideMarked" | "invoicePaymentMode">[],
): SummaryChip[] {
  // A row marked «Ya la hice en Siigo» is done: it counts in no chip.
  const items = all.filter((i) => !i.outsideMarked).map((i) => ({ ...i, policy: creditNoteRowPolicy(i) }));
  if (items.length === 0) return [];
  const count = (pred: (i: (typeof items)[number]) => boolean) => items.filter(pred).length;
  const overdue = count((i) => i.alert === "overdue");
  const ready = count((i) => i.state === "ready" && i.policy.emit);
  const credit = count((i) => i.policy.modeBlock === "credit");
  const needsInvoice = count((i) => i.state === "needs_invoice");
  const outside = count((i) => i.state === "outside_app");
  const review = count((i) => i.policy.modeBlock === "unknown" || (i.policy.modeBlock === null && REVIEW_STATES.includes(i.state)));
  const chips: SummaryChip[] = [];
  if (overdue > 0) chips.push({ key: "overdue", label: plural(overdue, "vencida", "vencidas"), tone: "danger" });
  chips.push({ key: "ready", label: plural(ready, "lista para emitir", "listas para emitir"), tone: ready > 0 ? "ok" : "neutral" });
  if (credit > 0) chips.push({ key: "credit", label: `${credit} a crédito: hacer en Siigo Nube`, tone: "neutral" });
  if (needsInvoice > 0) chips.push({ key: "needs_invoice", label: plural(needsInvoice, "espera la factura", "esperan la factura"), tone: "warn" });
  if (outside > 0) chips.push({ key: "outside_app", label: `${outside} para hacer en Siigo Nube`, tone: "neutral" });
  if (review > 0) chips.push({ key: "review", label: `${review} por revisar`, tone: "warn" });
  return chips;
}

/** NP4 (H5, decision 5) — the info notice above the table; with today's selector on credit it says so and what to do. */
export function creditNoteQueueNotice(threshold: number, currentPaymentMode: InvoicePaymentMode | undefined): string {
  const base = `Hay que emitir la nota crédito antes de ${threshold} días hábiles.`;
  if (currentPaymentMode !== "credito") return base;
  return `${base} Modo actual: crédito. Las notas de facturas a crédito se hacen en Siigo Nube con el área que corresponde; márquelas con «Ya la hice en Siigo».`;
}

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
