import { describe, expect, it } from "vitest";
import { PANTALLAS, guiaHref, pantallaPorId } from "@/content/ayuda";

const todo = (id: string) => {
  const p = pantallaPorId(id)!;
  return [...p.pasos, ...(p.fallas ?? []), p.nota ?? ""].join("\n");
};

describe("UX8 · ayuda alineada con la pantalla", () => {
  it("H-03: historial nombra el botón PDF y el ojo; Anular está en «⋯»", () => {
    expect(todo("historial")).toContain("Pulse **PDF** o el ojo (**Ver lo que se envió**).");
    expect(todo("historial")).not.toContain("Descargar PDF");
    expect(todo("anular")).toContain("abra **⋯** en la fila y elija **Anular factura**");
    expect(todo("anular")).not.toContain("pulse **Anular** en la fila");
  });
  it("Y-02: sin la nota interna C1/C2", () => {
    expect(JSON.stringify(PANTALLAS)).not.toMatch(/C1\/C2/);
    expect(todo("catalogo")).toContain("conecte cada medio de pago de Provet con su tipo de pago en Siigo y pulse **Guardar**");
  });
  it("Y-03: «Pendientes antiguos» y «Otras» describen la pantalla", () => {
    expect(todo("paneles")).toContain("ventas viejas que nunca se facturaron aquí");
    expect(todo("cola")).toContain("búsquela en **Todas** (o en **Otras**, si aparece)");
  });
  it("AJ-01: «Todo funciona» incluye la DIAN", () => {
    expect(todo("conexiones")).toContain("Provet, Siigo y la DIAN responden");
    expect(todo("conexiones")).not.toContain("ambos responden");
  });
  it("Y-01: la guía completa abre la guía de la audiencia", () => {
    expect(guiaHref(pantallaPorId("catalogo")!)).toBe("/ayuda?guia=admin#catalogo");
    expect(guiaHref(pantallaPorId("cola")!)).toBe("/ayuda#cola");
  });
});
