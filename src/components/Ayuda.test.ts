import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AyudaBoton, AyudaPanel } from "@/components/AyudaBoton";
import { AyudaContenido } from "@/components/AyudaContenido";
import { AyudaGlobo, posicionGlobo, teclaDelGlobo } from "@/components/AyudaGlobo";
import { GLOSARIO, PANTALLAS, type AyudaPantalla } from "@/content/ayuda";

const cola = PANTALLAS.find((p) => p.id === "cola")!;
const pagos = PANTALLAS.find((p) => p.id === "pagos")!;
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("AyudaBoton / AyudaPanel", () => {
  it("el botón dice «¿Cómo funciona?» (y «Ayuda» en celular) y abre un diálogo", () => {
    const h = html(createElement(AyudaBoton, { pantalla: "cola" }));
    expect(h).toContain("¿Cómo funciona?");
    expect(h).toContain(">Ayuda<");
    expect(h).toContain('aria-haspopup="dialog"');
    expect(h).toContain('aria-expanded="false"');
    expect(h).not.toContain('role="dialog"');
  });

  it("una pantalla desconocida no pinta nada", () => {
    expect(html(createElement(AyudaBoton, { pantalla: "nada" }))).toBe("");
  });

  it("cerrado no pinta; abierto es un diálogo modal con foco atrapado (Drawer) y los 3 bloques", () => {
    expect(html(createElement(AyudaPanel, { pantalla: "cola", open: false, onClose: () => {} }))).toBe("");
    const h = html(createElement(AyudaPanel, { pantalla: "cola", open: true, onClose: () => {} }));
    expect(h).toContain('role="dialog"');
    expect(h).toContain('aria-modal="true"');
    expect(h).toContain("aria-labelledby=");
    expect(h).toContain("Cómo funciona: Cola");
    for (const t of ["Para qué sirve", "Cómo se usa", "Si algo sale mal", "Ver la guía completa", 'aria-label="Cerrar la ayuda"']) expect(h).toContain(t);
    expect(h).toContain("Por facturar");
  });
});

describe("AyudaContenido", () => {
  it("pinta los nombres exactos en negrita y el glosario de la pantalla", () => {
    const h = html(createElement(AyudaContenido, { pantalla: cola }));
    expect(h).toContain("<b");
    expect(h).toContain("Ya facturada en Siigo");
    expect(h).toContain("Qué significa cada palabra");
  });

  it("un texto «porRevisar» NO se renderiza: solo «Texto en revisión»", () => {
    const oculto: AyudaPantalla = { ...cola, estado: "porRevisar" };
    const h = html(createElement(AyudaContenido, { pantalla: oculto }));
    expect(h).toContain("Texto en revisión");
    expect(h).not.toContain(cola.paraQue);
    expect(h).not.toContain("Ya facturada en Siigo");
  });

  it("una pantalla pendiente: «Ayuda pendiente», sin texto inventado", () => {
    const pendiente = { ...pagos, estado: "porRevisar" as const, paraQue: "", pasos: [], fallas: [], nota: undefined, pendienteMotivo: "decisión abierta" };
    const h = html(createElement(AyudaContenido, { pantalla: pendiente }));
    expect(h).toContain("Ayuda pendiente");
    expect(h).not.toContain("Cómo se usa");
  });

  it("pagos (A2, aprobada 2026-11-16): se muestra con sus pasos y «Recibo hecho»", () => {
    const h = html(createElement(AyudaContenido, { pantalla: pagos }));
    expect(h).not.toContain("Ayuda pendiente");
    expect(h).toContain("Recibo hecho");
  });

  it("celular: avisa «Solo consulta»", () => {
    expect(html(createElement(AyudaContenido, { pantalla: cola, soloConsulta: true }))).toContain("Solo consulta");
    expect(html(createElement(AyudaContenido, { pantalla: cola }))).not.toContain("Solo consulta");
  });
});

describe("AyudaGlobo", () => {
  it("es un botón con nombre «Qué es: …», cerrado por defecto", () => {
    const h = html(createElement(AyudaGlobo, { term: "estado-dian" }));
    expect(h).toContain("<button");
    expect(h).toContain('aria-label="Qué es: Estado en la DIAN"');
    expect(h).toContain('aria-expanded="false"');
    expect(h).not.toContain('role="dialog"');
  });

  it("término desconocido o «porRevisar»: no pinta nada", () => {
    expect(html(createElement(AyudaGlobo, { term: "no-existe" }))).toBe("");
    const t = GLOSARIO.find((x) => x.id === "cufe")!;
    t.estado = "porRevisar";
    try {
      expect(html(createElement(AyudaGlobo, { term: "cufe" }))).toBe("");
    } finally {
      t.estado = "aprobado";
    }
  });

  it("Esc cierra solo si está abierto", () => {
    expect(teclaDelGlobo("Escape", true)).toBe("cerrar");
    expect(teclaDelGlobo("Escape", false)).toBeNull();
    expect(teclaDelGlobo("Enter", true)).toBeNull();
  });

  it("el globo no se sale de la pantalla y sube si no cabe abajo", () => {
    expect(posicionGlobo({ left: 10, top: 100, bottom: 120 }, 1200, 800)).toEqual({ left: 8, top: 128, arriba: false });
    expect(posicionGlobo({ left: 1190, top: 100, bottom: 120 }, 1200, 800).left).toBe(1200 - 300 - 8);
    const abajo = posicionGlobo({ left: 300, top: 700, bottom: 720 }, 1200, 800);
    expect(abajo.arriba).toBe(true);
    expect(abajo.top).toBe(692);
  });
});
