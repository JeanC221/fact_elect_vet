import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsultationQueue, countByQueueFilter, filterByQueueFilter } from "@/components/ConsultationQueue";
import { nextVerifiedInvoicedIds, partitionQueueRows, type QueueStateWire } from "@/mappers/queueStateWire";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

const SINCE = "2026-10-05T15:30:00.000Z"; // 10:30 Bogotá

function row(id: string, queueState?: QueueStateWire | null): ConsultationQueueRow {
  return {
    id, clientId: "c", clientName: `Cliente ${id}`, clientDoc: "1", identificationType: "CC", identificationNumber: "1",
    email: "", phone: "", items: [], patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed",
    createdAt: new Date("2026-10-05T12:00:00Z"), totalMismatch: null, fullyReversed: false,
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

  it("M.8 (Q2): a row without server state is «Sin verificar» with «Facturar» disabled («Verificando estado…»)", () => {
    const m = html([row("X", null), row("Y"), row("Z", CASES.PENDIENTE)]);
    for (const id of ["X", "Y"]) {
      expect(tr(m, id)).toContain("Sin verificar");
      expect(facturarDisabled(tr(m, id)), id).toBe(true);
      expect(tr(m, id)).toContain("Verificando estado…");
    }
    expect(facturarDisabled(tr(m, "Z"))).toBe(false);
  });

  it("M.8: cached rows (status null/unavailable) reach the table with no state ⇒ none can be billed", () => {
    for (const status of [null, "unavailable"] as const) {
      const part = partitionQueueRows([row("P", CASES.PENDIENTE), row("Q", CASES.REBILL)], status, new Set());
      const m = html(part.rows);
      expect(facturarDisabled(tr(m, "P")), `${status} P`).toBe(true);
      expect(facturarDisabled(tr(m, "Q")), `${status} Q`).toBe(true);
    }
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

  describe("M.8 — stale PENDIENTE against the cross-tab invoiced set (E5)", () => {
    const verified = new Set(["P", "R", "E", "ED"]);
    const rows = [row("P", CASES.PENDIENTE), row("R", CASES.REBILL), row("E", CASES.EMITTING), row("ED", CASES.EDITING), row("N", CASES.PENDIENTE)];

    it("ok: a plain PENDIENTE the verified set calls invoiced is hidden and counted", () => {
      const r = partitionQueueRows(rows, "ok", new Set(), verified);
      expect(r.rows.map((x) => x.id)).toEqual(["R", "E", "ED", "N"]);
      expect(r.hiddenInvoiced).toBe(1);
      expect(r.unverified).toBe(false);
    });

    it("keeps rebill (annulled ⇒ billable again), EN_PROCESO and EN_EDICION even when in the set", () => {
      const r = partitionQueueRows(rows, "ok", new Set(), verified);
      expect(r.rows.map((x) => x.id)).toEqual(expect.arrayContaining(["R", "E", "ED"]));
    });

    it("the history set alone (3rd argument) never hides a trusted PENDIENTE", () => {
      const r = partitionQueueRows(rows, "ok", new Set(["P", "R", "N"]));
      expect(r.rows.map((x) => x.id)).toEqual(["P", "R", "E", "ED", "N"]);
      expect(r.hiddenInvoiced).toBe(0);
    });

    it("without the verified set, or an empty one ⇒ unchanged", () => {
      expect(partitionQueueRows(rows, "ok", new Set()).rows).toHaveLength(5);
      expect(partitionQueueRows(rows, "ok", new Set(), new Set()).rows).toHaveLength(5);
    });
  });

  it("does not mutate its input", () => {
    const input = [row("P", CASES.PENDIENTE)];
    partitionQueueRows(input, "unavailable", new Set());
    expect(input[0].queueState).toBe(CASES.PENDIENTE);
  });
});

describe("13.12 — fallback filter from the last verified server state", () => {
  const LEGACY = S("FACTURADO", "legacy_history", "Facturada (registro sin claim)"); // B9: no claim
  const INVOICED = S("FACTURADO", null, null);
  const live = [row("P", CASES.PENDIENTE), row("F", INVOICED), row("L", LEGACY), row("R", CASES.REBILL)];
  const ids = (r: { rows: ConsultationQueueRow[] }) => r.rows.map((x) => x.id);

  it.each([
    // [case, status, verified set, history page, listed, unverified]
    ["verified ⇒ unchanged (the set is not consulted)", "ok", new Set(["P", "R"]), new Set<string>(), ["P", "R"], false],
    ["unavailable with set ⇒ hides FACTURADO incl. legacy_history", "unavailable", new Set(["F", "L"]), new Set<string>(), ["P", "R"], true],
    ["unavailable without set ⇒ as today without history: list + unverified", "unavailable", new Set<string>(), new Set<string>(), ["P", "F", "L", "R"], true],
    ["unavailable: set ∪ loaded history page", "unavailable", new Set(["F"]), new Set(["L"]), ["P", "R"], true],
    ["no fetch yet (cached rows) with set ⇒ hides FACTURADO", null, new Set(["F", "L"]), new Set<string>(), ["P", "R"], true],
  ] as const)("%s", (_case, status, verified, page, listed, unverified) => {
    const filter = new Set([...verified, ...page]);
    const r = partitionQueueRows(live, status, filter);
    expect(ids(r)).toEqual(listed);
    expect(r.unverified).toBe(unverified);
  });

  it("verified poll ⇒ next set is exactly its FACTURADO rows (legacy_history included)", () => {
    const next = nextVerifiedInvoicedIds(live, "ok", new Set(["R", "GONE"]));
    // R was annulled and is billable again; GONE left the queue window.
    expect([...next].sort()).toEqual(["F", "L"]);
  });

  it("verified poll, row the server could not classify ⇒ keeps its previous membership", () => {
    const next = nextVerifiedInvoicedIds([row("A", null), row("B", null), row("F", INVOICED)], "ok", new Set(["A"]));
    expect([...next].sort()).toEqual(["A", "F"]);
  });

  it("verified poll with the same verdict ⇒ the same Set object (no write, no re-render)", () => {
    const prev = new Set(["L", "F"]);
    expect(nextVerifiedInvoicedIds(live, "ok", prev)).toBe(prev);
  });

  it.each(["unavailable", null] as const)("%s poll ⇒ the previous set, untouched", (status) => {
    const prev = new Set(["F"]);
    expect(nextVerifiedInvoicedIds([row("F", CASES.PENDIENTE)], status, prev)).toBe(prev);
  });

  it("end to end: verified poll, then the server state goes away ⇒ invoiced rows stay hidden", () => {
    const verified = nextVerifiedInvoicedIds(live, "ok", new Set());
    const r = partitionQueueRows(live, "unavailable", verified);
    expect(ids(r)).toEqual(["P", "R"]);
    expect(r.rows.every((x) => x.queueState === null)).toBe(true);
  });
});

describe("ConsultationQueue — filtro «Por facturar» por defecto (C-UX.3)", () => {
  const pend = (id: string): ConsultationQueueRow => ({ ...row(id), provetStatus: "pending" });
  const mixed = [row("C1"), row("C2"), row("C3"), pend("P1"), pend("P2")];

  it("counts each segment over all rows", () => {
    expect(countByQueueFilter(mixed)).toEqual({ closed: 3, pending: 2, all: 5 });
    expect(countByQueueFilter([])).toEqual({ closed: 0, pending: 0, all: 0 });
  });

  it("filters by Provet status; «all» hides nothing", () => {
    expect(filterByQueueFilter(mixed, "closed").map((r) => r.id)).toEqual(["C1", "C2", "C3"]);
    expect(filterByQueueFilter(mixed, "pending").map((r) => r.id)).toEqual(["P1", "P2"]);
    expect(filterByQueueFilter(mixed, "all")).toHaveLength(5);
  });

  it("renders «Por facturar» active by default, with the three counts visible and the in-progress rows out of the table", () => {
    const m = html(mixed);
    expect(m).toContain("Por facturar (3)");
    expect(m).toContain("En curso en Provet (2)");
    expect(m).toContain("Todas (5)");
    expect(m).toMatch(/aria-selected="true"[^>]*>Por facturar/);
    expect(m).toContain("3 consultas");
    expect(m).toContain('title="C1"');
    expect(m).not.toContain('title="P1"');
  });

  it("keeps the in-progress count visible even when nothing is ready to bill", () => {
    const m = html([pend("P1")]);
    expect(m).toContain("Por facturar (0)");
    expect(m).toContain("En curso en Provet (1)");
    expect(m).toContain("Sin consultas por facturar.");
  });
});
