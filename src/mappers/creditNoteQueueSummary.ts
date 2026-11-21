import type { CreditNoteQueueItem, CreditNoteQueueState } from "@/mappers/creditNoteQueue";
import { bogotaDay, businessDayDeadline } from "@/mappers/creditNoteBusinessDays";
import { formatCOP } from "@/mappers/consultationQueue";

/**
 * Pure presentation of the «Notas crédito pendientes» tab: the header counts (#4), the deadline date (#7), the short
 * state note (#6), the original invoice's date (#5) and the age of the list (#9). No decision about WHAT is pending
 * lives here: that is `creditNoteQueue.ts`.
 */

/** #1 — public entry of the product, no account ids (`docs/apis/EVIDENCIA_APIS.md` §1.21: there is no field to build a deep link). */
export const SIIGO_NUBE_URL = "https://siigonube.siigo.com/";

export type SummaryTone = "danger" | "ok" | "warn" | "neutral";
export interface SummaryChip {
  key: "overdue" | "ready" | "needs_invoice" | "outside_app" | "review";
  label: string;
  tone: SummaryTone;
}

const REVIEW_STATES: readonly CreditNoteQueueState[] = ["invoice_blocked", "full_reversal", "invalid", "in_progress", "unknown", "rejected"];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** #4 — counts by what the person has to do. «Listas» is always shown when there are rows: «0 listas» is information. */
export function creditNoteQueueSummary(items: readonly Pick<CreditNoteQueueItem, "state" | "alert">[]): SummaryChip[] {
  if (items.length === 0) return [];
  const count = (pred: (i: Pick<CreditNoteQueueItem, "state" | "alert">) => boolean) => items.filter(pred).length;
  const overdue = count((i) => i.alert === "overdue");
  const ready = count((i) => i.state === "ready");
  const needsInvoice = count((i) => i.state === "needs_invoice");
  const outside = count((i) => i.state === "outside_app");
  const review = count((i) => REVIEW_STATES.includes(i.state));
  const chips: SummaryChip[] = [];
  if (overdue > 0) chips.push({ key: "overdue", label: plural(overdue, "vencida", "vencidas"), tone: "danger" });
  chips.push({ key: "ready", label: plural(ready, "lista para emitir", "listas para emitir"), tone: ready > 0 ? "ok" : "neutral" });
  if (needsInvoice > 0) chips.push({ key: "needs_invoice", label: plural(needsInvoice, "espera la factura", "esperan la factura"), tone: "warn" });
  if (outside > 0) chips.push({ key: "outside_app", label: `${outside} para hacer en Siigo Nube`, tone: "neutral" });
  if (review > 0) chips.push({ key: "review", label: `${review} por revisar`, tone: "warn" });
  return chips;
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

/**
 * #6 — the line under the state badge. «Hacer en Siigo Nube» keeps its approved label (glossary) and loses the long
 * sentence: the button says what to do. Everything else keeps the server's message; `ready` has none.
 */
export function creditNoteStateNote(item: Pick<CreditNoteQueueItem, "state" | "message">): string | null {
  if (item.state === "ready") return null;
  if (item.state === "outside_app") return "Se facturó antes de usar la app.";
  return item.message;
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
