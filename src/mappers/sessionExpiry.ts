/** «hoy a las 18:40» si vence hoy; «el 21 oct. a las 18:40» si no (hora de Colombia, la de la clínica). */
export function formatSessionExpiry(exp: number, now = new Date()): string {
  const at = new Date(exp * 1000);
  const tz = "America/Bogota";
  const time = new Intl.DateTimeFormat("es-CO", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(d);
  if (day(at) === day(now)) return `hoy a las ${time}`;
  const date = new Intl.DateTimeFormat("es-CO", { timeZone: tz, day: "numeric", month: "short" }).format(at);
  return `el ${date} a las ${time}`;
}
