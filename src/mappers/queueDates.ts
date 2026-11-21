import type { ConsultationQueueRow } from "./consultationQueue";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"] as const;

/** «18 oct 2026» y «10:12» (24 h) en hora de Colombia (UTC-5): día con el mes en letras y el año siempre, para que ninguna fecha se preste a dudas; la hora va aparte. */
export function formatQueueDate(value: Date): { day: string; time: string } {
  const parts = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Bogota" }).formatToParts(new Date(value));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: `${Number(get("day"))} ${MONTHS[Number(get("month")) - 1] ?? ""} ${get("year")}`, time: `${get("hour")}:${get("minute")}` };
}

const WEEKDAYS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"] as const;

/** Año, mes y día en hora de Colombia como número de día UTC (para restar días sin que el cambio de hora estorbe). */
function bogotaDay(value: Date): { y: number; m: number; d: number; n: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "numeric", day: "numeric", timeZone: "America/Bogota" }).formatToParts(value);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const [y, m, d] = [get("year"), get("month"), get("day")];
  return { y, m, d, n: Date.UTC(y, m - 1, d) / 86_400_000 };
}

/**
 * La fecha de la tabla de la cola, legible de un vistazo (mezcla aprobada 2026-11-21): «Hoy», «Ayer», «jue 19 nov» (hasta 6 días),
 * «10 nov» (más antigua) y el año solo si no es el actual. La hora va aparte, en hora de Colombia. Una fecha futura no dice «Hoy».
 * Depende del reloj: quien la pinta se vuelve a pintar con el sondeo de la cola, así «Hoy» pasa a «Ayer» sin recargar.
 */
export function formatQueueWhen(value: Date, now: Date = new Date()): { day: string; time: string } {
  const { time } = formatQueueDate(value);
  const at = bogotaDay(value);
  const today = bogotaDay(now);
  const ago = today.n - at.n;
  const short = `${at.d} ${MONTHS[at.m - 1] ?? ""}`;
  if (ago === 0) return { day: "Hoy", time };
  if (ago === 1) return { day: "Ayer", time };
  if (ago >= 2 && ago <= 6) return { day: `${WEEKDAYS[new Date(at.n * 86_400_000).getUTCDay()]} ${short}`, time };
  return { day: at.y === today.y ? short : `${short} ${at.y}`, time };
}

/** Cuándo Provet finalizó la factura (la fecha que usa la regla del corte), o `null` si la consulta sigue abierta o Provet no dio un instante legible. */
export function finalizedDate(row: ConsultationQueueRow): Date | null {
  const ms = row.provetStatus === "closed" && row.finalizedAt ? Date.parse(row.finalizedAt) : NaN;
  return Number.isFinite(ms) ? new Date(ms) : null;
}
/** Fecha con la que se ordena y se resume una fila: la finalización y, si no la tiene, la creación. */
export const effectiveDate = (row: ConsultationQueueRow): Date => finalizedDate(row) ?? new Date(row.createdAt);
