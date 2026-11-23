import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConsultationQueue } from "@/components/ConsultationQueue";
import { InvoiceHistory } from "@/components/InvoiceHistory";
import { CreditNoteQueuePanel } from "@/components/CreditNoteQueuePanel";
import { historyLoadError, historyHasNoData, queueHasNoData } from "@/mappers/uxEstados";
import { summarizeHealth } from "@/mappers/healthSummary";
import type { ServiceHealth, ServiceName, ServiceState } from "@/schemas/health";

const PAGE_PROPS = { page: 1, pageSize: 15 as const, status: "All" as const, search: "", sort: null, entries: [], rows: [], total: 0, onPageChange: () => {}, onPageSizeChange: () => {}, onStatusChange: () => {}, onSearchChange: () => {}, onSort: () => {} };
const svc = (name: ServiceName, state: ServiceState): ServiceHealth => ({ name, label: name, state, latencyMs: 100, detail: "x", checkedAt: "2026-10-20T15:00:00Z" });

describe("UX4 · AJ-01 — el resumen de salud evalúa la DIAN", () => {
  it("DIAN sin responder con Siigo y Provet bien: no dice «Todo funciona»", () => {
    const s = summarizeHealth([svc("provet", "online"), svc("siigo", "online"), svc("dian", "offline")]);
    expect(s.tone).toBe("warn");
    expect(s.title).not.toContain("Todo funciona");
    expect(s.title).toBe("La DIAN no responde (según Siigo): puede emitir, pero las facturas quedarán en «Esperando respuesta»");
  });
  it("Siigo y Provet siguen mandando sobre la DIAN", () => {
    expect(summarizeHealth([svc("provet", "online"), svc("siigo", "offline"), svc("dian", "offline")]).tone).toBe("err");
    expect(summarizeHealth([svc("provet", "offline"), svc("siigo", "online"), svc("dian", "offline")]).title).toContain("Provet no responde");
  });
  it("todo en línea sigue en verde", () => {
    expect(summarizeHealth([svc("provet", "online"), svc("siigo", "online"), svc("dian", "online")]).title).toBe("Todo funciona: puede facturar");
  });
});

describe("UX4 · H-02 — el diagnóstico del historial no culpa a la conexión si la respuesta llegó", () => {
  it("respuesta ok pero ilegible → «respondió algo inesperado»", () => {
    expect(historyLoadError(true)).toBe("El servidor respondió algo inesperado. No se muestra el historial para no confundir. Reintente en un minuto.");
  });
  it("respuesta no ok o sin red → el aviso de conexión de siempre", () => {
    expect(historyLoadError(false)).toContain("problema de conexión con el servidor");
    expect(historyLoadError(false)).not.toContain("inesperado");
  });
});

describe("UX4 · C-02 y H-01 — sin datos no se afirma «0»", () => {
  it("queueHasNoData / historyHasNoData", () => {
    expect(queueHasNoData(true, 0)).toBe(true);
    expect(queueHasNoData(true, 3)).toBe(false);
    expect(queueHasNoData(false, 0)).toBe(false);
    expect(historyHasNoData("x", 0)).toBe(true);
    expect(historyHasNoData("x", 2)).toBe(false);
    expect(historyHasNoData(null, 0)).toBe(false);
  });

  it("cola con Provet caído y sin filas: sin «0 por facturar», sin contadores y sin el aviso «según el historial»", () => {
    const m = renderToStaticMarkup(createElement(ConsultationQueue, { rows: [], connectionIssue: true, stateUnverified: true, isInitialLoading: false }));
    expect(m).toContain("Sin datos de Provet");
    expect(m).not.toContain("0 por facturar");
    expect(m).not.toContain("según el historial");
    expect(m).not.toContain("Todas (0)");
    expect(m).toContain("No se pudo traer la lista de consultas");
  });
  it("cola con la conexión caída pero filas ya cargadas: conserva subtítulo y aviso", () => {
    const row = { id: "C1", clientId: "c", clientName: "X", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [], patientName: "P", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-10-05T12:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: null };
    const m = renderToStaticMarkup(createElement(ConsultationQueue, { rows: [row as never], connectionIssue: true, stateUnverified: true, isInitialLoading: false }));
    expect(m).not.toContain("Sin datos de Provet");
    expect(m).toContain("según el historial");
  });

  it("historial con error de carga y sin filas: «Sin datos», sin «0 documentos» y sin paginación", () => {
    const m = renderToStaticMarkup(createElement(InvoiceHistory, { ...PAGE_PROPS, loadError: "x" } as never));
    expect(m).toContain("Sin datos");
    expect(m).not.toContain("0 documentos");
    expect(m).not.toContain("Mostrando");
    expect(m).toContain("No se pudo cargar el historial");
  });
  it("historial sin error y sin filas conserva «0 documentos» y la paginación", () => {
    const m = renderToStaticMarkup(createElement(InvoiceHistory, PAGE_PROPS as never));
    expect(m).toContain("0 documentos");
    expect(m).toContain("Mostrando");
  });
});

describe("UX4 · N-01 — la cola de notas crédito no culpa a Provet", () => {
  const html = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(CreditNoteQueuePanel, { data: null, isLoading: false, loadError: "No se pudo leer la base de datos", onRefresh: () => {}, onEmit: () => {}, ...props }));
  it("título y cuerpo nuevos, sin «Provet» en el título ni «revise en Provet»", () => {
    const m = html({});
    expect(m).toContain("No se pudo cargar la lista de notas crédito");
    expect(m).toContain("No sabemos si hay devoluciones por emitir. No se perdió nada; pulse Reintentar en un minuto.");
    expect(m).not.toContain("No se pudo consultar Provet");
    expect(m).not.toContain("revise en Provet");
  });
  it("el detalle técnico solo lo ve administración", () => {
    expect(html({})).not.toContain("No se pudo leer la base de datos");
    expect(html({ isAdmin: true })).toContain("No se pudo leer la base de datos");
  });
});
