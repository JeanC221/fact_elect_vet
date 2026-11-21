import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InvoiceHistory } from "@/components/InvoiceHistory";
import { countDianRejected, formatDianCheckedAgo, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

const NOW = new Date("2026-10-06T12:00:00Z");

function entry(id: string, extra: Partial<InvoiceHistoryEntry> = {}): InvoiceHistoryEntry {
  return { invoiceId: id, cufe: "", status: "Draft", consultationId: `c-${id}`, paymentMethod: "Efectivo", emittedAt: new Date("2026-10-06T10:00:00Z"), patientName: "Firulais", ...extra };
}

const PAGE_PROPS = {
  page: 1, pageSize: 15 as const, status: "All" as const, search: "", sort: null,
  onPageChange: () => {}, onPageSizeChange: () => {}, onStatusChange: () => {}, onSearchChange: () => {}, onSort: () => {},
};

function html(entries: InvoiceHistoryEntry[], props: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(createElement(InvoiceHistory, { ...PAGE_PROPS, entries, rows: [], total: entries.length, now: NOW, ...props }));
}
/** The row plus the rejection-reason row under it (H-05), up to the next document row. */
function tr(markup: string, id: string): string {
  const chunks = markup.split("<tr ");
  const i = chunks.findIndex((c) => c.includes(`title="${id}"`));
  if (i < 0) throw new Error(`row ${id} not rendered`);
  let end = i + 1;
  while (end < chunks.length && !chunks[end].includes("title=\"")) end++;
  return chunks.slice(i, end).join("<tr ");
}

describe("InvoiceHistory — DIAN state per row (11.11)", () => {
  const rejected = entry("R", { status: "Rejected", stampRequested: true, documentKind: "invoice", dianErrors: "NIT del adquirente inválido", dianCheckedAt: new Date("2026-10-06T11:45:00Z") });

  it("Rejected: label, detail, last check and the Siigo Nube instruction", () => {
    const r = tr(html([rejected]), "R");
    expect(r).toContain("Rechazada");
    expect(r).toContain("NIT del adquirente inválido");
    expect(r).toContain("Última consulta a la DIAN: hace 15 min");
    expect(r).toContain("reenvíela desde Siigo Nube");
  });
  it("Rejected without dian_errors: no detail block", () => {
    expect(tr(html([entry("X", { status: "Rejected" })]), "X")).not.toContain("<details");
  });
  it("Draft never checked: no «Última consulta»", () => {
    expect(tr(html([entry("D", { status: "Draft" })]), "D")).not.toContain("Última consulta");
  });
  it("Accepted shows no rejection detail", () => {
    const r = tr(html([entry("A", { status: "Accepted", dianErrors: "viejo" })]), "A");
    expect(r).not.toContain("<details");
  });
  it("H-05: «Preguntar a la DIAN» ya no está en la fila (la app pregunta sola)", () => {
    const eligible = entry("E", { stampRequested: true, documentKind: "invoice" });
    const m = html([eligible, rejected], { onCheckDian: () => {} });
    expect(m).not.toContain("Preguntar a la DIAN");
  });
});

describe("history DIAN helpers (11.11)", () => {
  it("countDianRejected counts only Rejected", () => {
    expect(countDianRejected([entry("1", { status: "Rejected" }), entry("2"), entry("3", { status: "Rejected" })])).toBe(2);
    expect(countDianRejected([])).toBe(0);
  });
  it("formatDianCheckedAgo", () => {
    const ago = (ms: number) => formatDianCheckedAgo(new Date(NOW.getTime() - ms), NOW);
    expect(ago(10_000)).toBe("hace menos de 1 min");
    expect(ago(5 * 60_000)).toBe("hace 5 min");
    expect(ago(3 * 3_600_000)).toBe("hace 3 h");
    expect(ago(72 * 3_600_000)).toBe("hace 3 d");
    expect(ago(-60_000)).toBe("hace menos de 1 min");
  });
});

describe("InvoiceHistory — server page (13.13)", () => {
  it("shows the server's total and does not slice the rows it is given", () => {
    const entries = Array.from({ length: 20 }, (_, i) => entry(`P${i}`));
    const m = html(entries, { total: 142 });
    expect(m).toContain("142 documentos");
    expect(entries.every((e) => m.includes(`title="${e.invoiceId}"`))).toBe(true);
  });
  it("a failed read says so instead of «Todavía no hay documentos»", () => {
    const m = html([], { loadError: "Es un problema de conexión con el servidor." });
    expect(m).toContain("No se pudo cargar el historial");
    expect(m).toContain("Es un problema de conexión");
    expect(m).not.toContain("Todavía no hay documentos");
    expect(m).not.toContain("Ningún documento coincide");
  });
  it("empty without filters vs empty with a search (H-03)", () => {
    expect(html([])).toContain("Todavía no hay documentos");
    expect(html([])).not.toContain("Por facturar"); // H-07: sin manejador no hay botón
    const m = html([], { search: "zzz", status: "Annulled" });
    expect(m).toContain("Ningún documento coincide");
    expect(m).toContain("No hay documentos anulados con «zzz».");
    expect(m).not.toContain("Todavía no hay documentos");
  });
});

describe("InvoiceHistory — presentation (T14 H-01…H-06)", () => {
  const cn = entry("N", { status: "Accepted", documentKind: "credit_note", formSnapshot: { paidAmount: 85000 } as InvoiceHistoryEntry["formSnapshot"] });
  const partial = entry("P", { status: "Accepted", documentKind: "partial_credit_note", formSnapshot: { paidAmount: 310000 } as InvoiceHistoryEntry["formSnapshot"] });
  const inv = entry("F", { status: "Accepted", documentKind: "invoice", formSnapshot: { paidAmount: 85000 } as InvoiceHistoryEntry["formSnapshot"] });

  it("H-01: total as pesos, «−» on a credit note, «—» on a partial one (its row carries the original invoice's amount)", () => {
    const m = html([inv, cn, partial]);
    expect(tr(m, "F")).toContain("$85.000");
    expect(tr(m, "F")).not.toContain("−");
    expect(tr(m, "N")).toContain("− $85.000");
    expect(tr(m, "P")).not.toContain("$310.000");
  });
  it("H-01: the document kind under the number; «Draft» reads «Esperando respuesta»", () => {
    const m = html([inv, cn, partial, entry("W")], { onAnnul: () => {} });
    expect(tr(m, "F")).toContain("Factura");
    expect(tr(m, "N")).toContain("Nota crédito");
    expect(tr(m, "P")).toContain("Nota crédito parcial");
    expect(tr(m, "W")).toContain("Esperando respuesta");
    expect(m).not.toContain("Borrador");
  });
  it("H-01: the filter reads «Esperando respuesta» and the count says «documentos»", () => {
    const m = html([inv]);
    expect(m).toContain("Filtrar por estado");
    expect(m).toContain("Aceptados");
    expect(m).toContain("1 documento");
  });
  it("H-02: first load shows skeleton rows; a page change says «Actualizando…»", () => {
    expect(html([], { isLoading: true })).toContain('aria-busy="true"');
    expect(html([], { isLoading: true })).toContain("Cargando…");
    expect(html([inv], { isRefreshing: true })).toContain("Actualizando…");
    expect(html([inv])).not.toContain("Actualizando…");
  });
  it("H-04: error with a retry button, and the old rows stay visible with the time of their data", () => {
    const m = html([inv], { loadError: "x", onRetry: () => {}, loadedAt: new Date("2026-10-06T15:41:00Z").getTime() });
    expect(m).toContain("Reintentar ahora");
    expect(m).toContain('role="alert"');
    expect(m).toContain("Datos de las 10:41");
    expect(m).toContain('title="F"');
  });
  it("H-05: the DIAN text is shown verbatim, under the row, with what to do", () => {
    const r = tr(html([entry("R", { status: "Rejected", dianErrors: "Regla FAJ43b: El NIT no existe." })]), "R");
    expect(r).toContain("Mensaje de la DIAN (textual)");
    expect(r).toContain("Regla FAJ43b: El NIT no existe.");
    expect(r).toContain("Qué hacer");
    expect(r).toContain("Ocultar motivo");
  });
});
