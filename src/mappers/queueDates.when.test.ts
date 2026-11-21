import { describe, expect, it } from "vitest";
import { formatQueueWhen } from "@/mappers/queueDates";

/** «Ahora» = sábado 21 nov 2026, 10:00 en Colombia (15:00 UTC). */
const NOW = new Date("2026-11-21T15:00:00Z");
const when = (iso: string) => formatQueueWhen(new Date(iso), NOW);

describe("formatQueueWhen — día relativo y hora de Colombia", () => {
  it("hoy y ayer, con la hora en hora de Bogotá (no UTC)", () => {
    expect(when("2026-11-21T14:30:00Z")).toEqual({ day: "Hoy", time: "09:30" });
    expect(when("2026-11-21T03:00:00Z")).toEqual({ day: "Ayer", time: "22:00" });
  });
  it("hasta 6 días atrás: día de la semana y fecha corta", () => {
    expect(when("2026-11-19T23:07:00Z")).toEqual({ day: "jue 19 nov", time: "18:07" });
    expect(when("2026-11-15T18:41:00Z")).toEqual({ day: "dom 15 nov", time: "13:41" });
  });
  it("más antiguo: día y mes; el año solo si no es el actual", () => {
    expect(when("2026-11-10T15:00:00Z").day).toBe("10 nov");
    expect(when("2025-12-30T15:00:00Z").day).toBe("30 dic 2025");
  });
  it("una fecha futura (reloj desfasado) no dice «Hoy»: muestra la fecha", () => {
    expect(when("2026-11-23T15:00:00Z").day).toBe("23 nov");
  });
});
