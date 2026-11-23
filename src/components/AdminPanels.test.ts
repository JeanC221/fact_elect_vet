import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DianDocList } from "@/components/DianDocList";
import { AnnulmentDetectorPanel } from "@/components/AnnulmentDetectorPanel";
import { AuditPanel } from "@/components/AuditPanel";
import { HistoryRepairPanel } from "@/components/HistoryRepairPanel";
import { StalePendingPanel } from "@/components/StalePendingPanel";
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
    expect(m).toContain("Su sesión se cerró");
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
  it("las listas que cargan usan esqueleto (no solo un giro con texto)", () => {
    const m = renderToStaticMarkup(createElement(InvoiceClaimsPanel));
    expect(m).toContain("data-skeleton-row");
    expect(m).toContain("Consultando notas crédito bloqueadas…");
  });
});

describe("paneles de 14.18b en su primer pintado (AD-07…AD-11)", () => {
  it("Reparar historial: «Pulse Buscar para revisar», sin jerga de base de datos", () => {
    const m = renderToStaticMarkup(createElement(HistoryRepairPanel));
    expect(m).toContain("Para qué sirve:");
    expect(m).toContain("Pulse");
    expect(m).toContain("para revisar");
    expect(m).not.toContain("huérfanos");
    expect(m).not.toContain("El historial está completo");
  });
  it("Facturas revertidas en Provet: título nuevo, aviso de parciales y «Consultando Provet…» sin vacío falso", () => {
    const m = renderToStaticMarkup(createElement(AnnulmentDetectorPanel));
    expect(m).toContain("Facturas revertidas en Provet y vigentes aquí");
    expect(m).not.toContain("sin reconciliar");
    expect(m).toContain("Consultando Provet…");
    expect(m).not.toContain("No hay facturas por anular");
    expect(m).toContain("max-w-[760px]");
  });
  it("Pendientes antiguos: «Buscar», sin «ventana de sincronización» y sin vacío falso", () => {
    const m = renderToStaticMarkup(createElement(StalePendingPanel));
    expect(m).toContain("Pendientes antiguos");
    expect(m).not.toContain("ventana de sincronización");
    expect(m).not.toContain("No hay pendientes antiguos");
  });
  it("Auditoría: 1040 px, filtros con etiqueta y «Elija los filtros y pulse Buscar» antes de buscar", () => {
    const m = renderToStaticMarkup(createElement(AuditPanel));
    expect(m).toContain("max-w-[1040px]");
    expect(m).toContain('for="audit-event"');
    expect(m).toContain("Elija los filtros y pulse");
    expect(m).toContain("Desbloqueos de factura");
    expect(m).not.toContain("Liberaciones");
    expect(m).not.toContain("Sin eventos");
  });
});
