import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DianDocList } from "@/components/DianDocList";
import { DianStatusPanel } from "@/components/DianStatusPanel";
import { InvoiceClaimsPanel } from "@/components/InvoiceClaimsPanel";
import { PanelCard, SessionExpiredAlert } from "@/components/ui/AdminPanel";
import type { DianDocLine } from "@/mappers/dianStatusPanel";

const row = (extra: Partial<DianDocLine> = {}): DianDocLine => ({
  id: "inv-1",
  label: "Factura FE-1-2186 · consulta #48222",
  age: "emitida hace 2 d",
  checked: "última consulta DIAN hace 1 d",
  errors: "Regla FAJ43b: El NIT del adquiriente no existe en el RUT.",
  ...extra,
});

describe("PanelCard / SessionExpiredAlert (AD-01, AD-02)", () => {
  it("la tarjeta mide 760 px y trae el título como h2", () => {
    const m = renderToStaticMarkup(createElement(PanelCard, { title: "Estado DIAN", children: "x" }));
    expect(m).toContain("max-w-[760px]");
    expect(m).toContain("<h2");
    expect(m).toContain("Estado DIAN");
  });
  it("sesión vencida: aviso con role=alert y enlace «Iniciar sesión» a /login", () => {
    const m = renderToStaticMarkup(createElement(SessionExpiredAlert));
    expect(m).toContain('role="alert"');
    expect(m).toContain("Su sesión venció");
    expect(m).toContain('href="/login"');
    expect(m).toContain("Iniciar sesión");
  });
});

describe("DianDocList (AD-01)", () => {
  const html = (props: Record<string, unknown>) =>
    renderToStaticMarkup(createElement(DianDocList, { title: "Rechazados por la DIAN", icon: null, rows: [row()], tone: "err", ...props }));
  it("el rechazo de la DIAN va textual y a la vista (no plegado), con conteo y «Qué hacer»", () => {
    const m = html({ action: "corrija el documento en Siigo Nube." });
    expect(m).toContain("Rechazados por la DIAN (1)");
    expect(m).toContain("Mensaje de la DIAN (textual)");
    expect(m).toContain("Regla FAJ43b: El NIT del adquiriente no existe en el RUT.");
    expect(m).toContain("Qué hacer:");
    expect(m).not.toContain("<details");
  });
  it("sin acción no hay «Qué hacer»; sin filas no pinta nada", () => {
    expect(html({ rows: [row({ errors: null })] })).not.toContain("Qué hacer:");
    expect(html({ rows: [] })).toBe("");
  });
});

describe("paneles en su primer pintado (AD-02, AD-03)", () => {
  it("Estado DIAN: «Para qué sirve», «Actualizar» y nada de «todo al día» antes de leer", () => {
    const m = renderToStaticMarkup(createElement(DianStatusPanel));
    expect(m).toContain("Para qué sirve:");
    expect(m).toContain("Actualizar");
    expect(m).not.toContain("Todo al día con la DIAN");
  });
  it("Emisiones bloqueadas: «Revisar ahora en Siigo» (ya no «Reconciliar»), «Consultando…» y sin vacío falso", () => {
    const m = renderToStaticMarkup(createElement(InvoiceClaimsPanel));
    expect(m).toContain("Revisar ahora en Siigo");
    expect(m).not.toContain("Reconciliar ahora");
    expect(m).toContain("Consultando…");
    expect(m).not.toContain("No hay consultas bloqueadas");
  });
});
