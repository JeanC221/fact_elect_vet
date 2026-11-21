import type { ConsultationQueueRow } from "./consultationQueue";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

/** «18 oct 2026» y «10:12» (24 h) en hora de Colombia (UTC-5): día con el mes en letras y el año siempre, para que ninguna fecha se preste a dudas; la hora va aparte. */
export function formatQueueDate(value: Date): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Bogota" }).formatToParts(new Date(value));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${Number(get("day"))} ${MONTHS[Number(get("month")) - 1] ?? ""} ${get("year")}`, time: `${get("hour")}:${get("minute")}` };
}

/** Cuándo Provet finalizó la factura (la fecha que usa la regla del corte), o `null` si la consulta sigue abierta o Provet no dio un instante legible. */
export function finalizedDate(row: ConsultationQueueRow): Date | null {
  const ms = row.provetStatus === "closed" && row.finalizedAt ? Date.parse(row.finalizedAt) : NaN;
  return Number.isFinite(ms) ? new Date(ms) : null;
}
/** Fecha con la que se ordena y se resume una fila: la finalización y, si no la tiene, la creación. */
export const effectiveDate = (row: ConsultationQueueRow): Date => finalizedDate(row) ?? new Date(row.createdAt);
