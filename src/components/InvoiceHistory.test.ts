import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InvoiceHistory } from "@/components/InvoiceHistory";
import { canCheckDian, countDianRejected, formatDianCheckedAgo, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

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
function tr(markup: string, id: string): string {
  const m = markup.split("<tr ").find((c) => c.includes(`title="${id}"`));
  if (!m) throw new Error(`row ${id} not rendered`);
  return m;
}

describe("InvoiceHistory — DIAN state per row (11.11)", () => {
  const rejected = entry("R", { status: "Rejected", stampRequested: true, documentKind: "invoice", dianErrors: "NIT del adquirente inválido", dianCheckedAt: new Date("2026-10-06T11:45:00Z") });

  it("Rejected: label, detail, last check and the Siigo Nube instruction", () => {
    const r = tr(html([rejected]), "R");
    expect(r).toContain("Rechazada por la DIAN");
    expect(r).toContain("NIT del adquirente inválido");
    expect(r).toContain("Última consulta DIAN: hace 15 min");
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
  it("«Consultar DIAN» only for eligible rows and only with the handler", () => {
    const eligible = entry("E", { stampRequested: true, documentKind: "invoice" });
    const noStamp = entry("N", { documentKind: "invoice" });
    const accepted = entry("A", { status: "Accepted", stampRequested: true, documentKind: "invoice" });
    const m = html([eligible, noStamp, accepted, rejected], { onCheckDian: () => {} });
    expect(tr(m, "E")).toContain('aria-label="Consultar DIAN"');
    expect(tr(m, "R")).toContain('aria-label="Consultar DIAN"');
    expect(tr(m, "N")).not.toContain("Consultar DIAN");
    expect(tr(m, "A")).not.toContain("Consultar DIAN");
    expect(tr(html([eligible]), "E")).not.toContain("Consultar DIAN");
  });
});

describe("history DIAN helpers (11.11)", () => {
  it("countDianRejected counts only Rejected", () => {
    expect(countDianRejected([entry("1", { status: "Rejected" }), entry("2"), entry("3", { status: "Rejected" })])).toBe(2);
    expect(countDianRejected([])).toBe(0);
  });
  it("canCheckDian excludes credit notes and legacy rows", () => {
    expect(canCheckDian({ status: "Draft", stampRequested: true, documentKind: "credit_note" })).toBe(false);
    expect(canCheckDian({ status: "Draft", stampRequested: undefined, documentKind: "invoice" })).toBe(false);
    expect(canCheckDian({ status: "Annulled", stampRequested: true, documentKind: "invoice" })).toBe(false);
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

describe("InvoiceHistory — actions per document kind (13.8)", () => {
  const onAnnul = () => {};
  const accepted = (id: string, kind?: InvoiceHistoryEntry["documentKind"]) => entry(id, { status: "Accepted", cufe: "abc", documentKind: kind });
  const xmlButton = (r: string) => r.slice(r.lastIndexOf("<button", r.indexOf('aria-label="Descargar XML"')), r.indexOf('aria-label="Descargar XML"'));

  it.each(["credit_note", "partial_credit_note"] as const)("%s: no «Anular» and XML disabled", (kind) => {
    const r = tr(html([accepted("N", kind)], { onAnnul, onDownload: () => {} }), "N");
    expect(r).not.toContain("Anular factura");
    expect(xmlButton(r)).toContain('disabled=""');
  });
  it.each([undefined, "invoice"] as const)("invoice (kind %s): «Anular» shown and XML enabled", (kind) => {
    const r = tr(html([accepted("F", kind)], { onAnnul, onDownload: () => {} }), "F");
    expect(r).toContain("Anular factura");
    expect(xmlButton(r)).not.toContain('disabled=""');
  });
});

describe("InvoiceHistory — server page (13.13)", () => {
  it("shows the server's total and does not slice the rows it is given", () => {
    const entries = Array.from({ length: 20 }, (_, i) => entry(`P${i}`));
    const m = html(entries, { total: 142 });
    expect(m).toContain("142 resultados");
    expect(entries.every((e) => m.includes(`title="${e.invoiceId}"`))).toBe(true);
  });
  it("a failed read says so instead of «Sin facturas emitidas»", () => {
    const m = html([], { loadError: "No se pudo consultar el historial de facturas." });
    expect(m).toContain("No se pudo consultar el historial");
    expect(m).not.toContain("Sin facturas emitidas");
  });
  it("empty without filters vs empty with a search", () => {
    expect(html([])).toContain("Sin facturas emitidas");
    expect(html([], { search: "zzz" })).toContain("Sin resultados para la búsqueda");
  });
});
