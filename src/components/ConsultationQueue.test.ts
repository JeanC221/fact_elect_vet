import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsultationQueue } from "@/components/ConsultationQueue";
import { partitionQueueRows, type QueueStateWire } from "@/mappers/queueStateWire";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

const SINCE = "2026-10-05T15:30:00.000Z"; // 10:30 Bogotá

function row(id: string, queueState?: QueueStateWire | null): ConsultationQueueRow {
  return {
    id, clientId: "c", clientName: `Cliente ${id}`, clientDoc: "1", identificationType: "CC", identificationNumber: "1",
    email: "", phone: "", items: [], patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed",
    invoiceStatus: "Draft", createdAt: new Date("2026-10-05T12:00:00Z"), totalMismatch: null, fullyReversed: false,
    hasCreditNote: false, queueState,
  };
}

const S = (state: QueueStateWire["state"], reason: QueueStateWire["reason"], message: string | null, extra: Partial<QueueStateWire> = {}): QueueStateWire =>
  ({ state, reason, message, ...extra });

const CASES: Record<string, QueueStateWire> = {
  PENDIENTE: S("PENDIENTE", null, null),
  REBILL: S("PENDIENTE", "rebill", "Factura anulada; puede refacturarse"), // B7
  EDITING: S("EN_EDICION", "editing_elsewhere", "Abierta en otro puesto (recepción)", { since: SINCE }), // 9.2 fila 2
  EMITTING: S("EN_PROCESO", "emitting", "Emitiéndose", { since: SINCE }), // B1
  UNKNOWN: S("ERROR", "unknown", "El resultado de la emisión no se pudo confirmar"), // B2
  ORPHAN: S("ERROR", "orphan_pending", "Emisión sin confirmar; la revisión automática está en curso", { since: SINCE }), // B4
};

function html(rows: ConsultationQueueRow[], props: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(createElement(ConsultationQueue, { rows, ...props }));
}

/** The `<tr>` of one consultation. */
function tr(markup: string, id: string): string {
  const m = markup.split("<tr ").find((chunk) => chunk.includes(`title="${id}"`));
  if (!m) throw new Error(`row ${id} not rendered`);
  return m;
}

const facturarDisabled = (rowHtml: string): boolean => /<button[^>]*disabled=""[^>]*>[^<]*<svg[\s\S]*?Facturar/.test(rowHtml);

describe("ConsultationQueue — server billing state per row (5.7)", () => {
  const rows = Object.entries(CASES).map(([id, q]) => row(id, q));
  const markup = html(rows);

  it("shows a badge and the server's message for each state", () => {
    expect(tr(markup, "PENDIENTE")).toContain("Pendiente");
    expect(tr(markup, "REBILL")).toContain("puede refacturarse");
    expect(tr(markup, "EDITING")).toContain("En edición");
    expect(tr(markup, "EDITING")).toContain("Abierta en otro puesto (recepción) desde 10:30");
    expect(tr(markup, "EMITTING")).toContain("En proceso");
    expect(tr(markup, "EMITTING")).toContain("Emitiéndose desde 10:30");
    expect(tr(markup, "UNKNOWN")).toContain("Error");
    expect(tr(markup, "ORPHAN")).toContain("revisión automática");
  });

  it("never renders the client-invented «Borrador» / invoiceStatus", () => {
    expect(markup).not.toContain("Borrador");
    expect(markup).not.toContain("Estado DIAN");
  });

  it("enables «Facturar» for PENDIENTE (incl. rebill) and EN_EDICION, disables it for EN_PROCESO and ERROR", () => {
    for (const id of ["PENDIENTE", "REBILL", "EDITING"]) expect(facturarDisabled(tr(markup, id)), id).toBe(false);
    for (const id of ["EMITTING", "UNKNOWN", "ORPHAN"]) expect(facturarDisabled(tr(markup, id)), id).toBe(true);
  });

  it("warns on «Facturar» for EN_EDICION", () => {
    expect(tr(markup, "EDITING")).toContain("Otro puesto la tiene abierta");
  });

  it("disables «Facturar» for a FACTURADO row if one reaches the table", () => {
    const m = html([row("DONE", S("FACTURADO", null, null))]);
    expect(facturarDisabled(tr(m, "DONE"))).toBe(true);
  });

  it("a row without server state is «Sin verificar» and keeps today's enabled button", () => {
    const m = html([row("X", null), row("Y")]);
    expect(tr(m, "X")).toContain("Sin verificar");
    expect(tr(m, "Y")).toContain("Sin verificar");
    expect(facturarDisabled(tr(m, "X"))).toBe(false);
  });

  it("shows the hidden-invoiced counter and the persistent unverified warning only when told to", () => {
    expect(html([row("A", CASES.PENDIENTE)], { hiddenInvoiced: 3 })).toContain("3 facturadas ocultas");
    expect(html([row("A", CASES.PENDIENTE)], { hiddenInvoiced: 1 })).toContain("1 facturada oculta");
    expect(html([row("A", CASES.PENDIENTE)])).not.toContain("ocultas");
    expect(html([row("A")], { stateUnverified: true })).toContain("No se pudo verificar el estado de facturación");
    expect(html([row("A", CASES.PENDIENTE)])).not.toContain("No se pudo verificar");
  });
});

describe("partitionQueueRows", () => {
  const all = [row("P", CASES.PENDIENTE), row("F", S("FACTURADO", null, null)), row("E", CASES.UNKNOWN), row("H", CASES.PENDIENTE)];
  const history = new Set(["H"]);

  it("ok: hides FACTURADO, counts it, keeps the rest with their state — history is not consulted (B7: rebill stays)", () => {
    const r = partitionQueueRows([...all, row("R", CASES.REBILL)], "ok", new Set(["R"]));
    expect(r.rows.map((x) => x.id)).toEqual(["P", "E", "H", "R"]);
    expect(r.hiddenInvoiced).toBe(1);
    expect(r.unverified).toBe(false);
    expect(r.rows[0].queueState).not.toBeNull();
  });

  it.each(["unavailable", null] as const)("%s: history filter, states dropped, unverified", (status) => {
    const r = partitionQueueRows(all, status, history);
    expect(r.rows.map((x) => x.id)).toEqual(["P", "F", "E"]);
    expect(r.rows.every((x) => x.queueState === null)).toBe(true);
    expect(r.hiddenInvoiced).toBe(0);
    expect(r.unverified).toBe(true);
  });

  it("ok but a row the server could not classify: history filter for that row and unverified", () => {
    const r = partitionQueueRows([row("N", null), row("H", null), row("P", CASES.PENDIENTE)], "ok", history);
    expect(r.rows.map((x) => x.id)).toEqual(["N", "P"]);
    expect(r.unverified).toBe(true);
  });

  it("does not mutate its input", () => {
    const input = [row("P", CASES.PENDIENTE)];
    partitionQueueRows(input, "unavailable", new Set());
    expect(input[0].queueState).toBe(CASES.PENDIENTE);
  });
});
