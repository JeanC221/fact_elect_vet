import { describe, it, expect } from "vitest";
import { matchExternalInvoices, type ExternalMatchRow, type SiigoIndexedInvoice } from "./siigoExternalMatch";
import { buildEmissionMarker } from "./emissionMarker";

// #16471 / FV-3-19861 (EVIDENCIA §1.19 SG1): finalized 15:43:38 COT, FV dated the same day.
const DOC = "1012345678";
const row = (over: Partial<ExternalMatchRow> = {}): ExternalMatchRow => ({
  id: "16471",
  customerIdentification: DOC,
  isNit: false,
  total: 90000,
  finalizedAt: "2026-10-20T20:43:38.000Z",
  ...over,
});
const fv = (over: Partial<SiigoIndexedInvoice> = {}): SiigoIndexedInvoice => ({
  name: "FV-3-19861",
  customerIdentification: DOC,
  total: 90000,
  date: "2026-10-20",
  observations: "",
  ...over,
});
const one = (rows: ExternalMatchRow[], invoices: SiigoIndexedInvoice[]) =>
  matchExternalInvoices(rows, invoices).byRow.get(rows[0].id);
const match = (rows: ExternalMatchRow[], invoices: SiigoIndexedInvoice[]) => matchExternalInvoices(rows, invoices).byRow;

describe("matchExternalInvoices — one FV, one row", () => {
  it("the measured case → «Ya facturada» with its name", () => {
    expect(one([row()], [fv()])).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it("no FV in the index → none", () => {
    expect(one([row()], [])).toEqual({ kind: "none" });
  });

  it("total off by one cent either way → none", () => {
    expect(one([row()], [fv({ total: 90000.01 })])).toEqual({ kind: "none" });
    expect(one([row()], [fv({ total: 89999.99 })])).toEqual({ kind: "none" });
  });

  it("totals equal to the cent despite float drift", () => {
    expect(one([row({ total: 0.1 + 0.2 })], [fv({ total: 0.3 })])).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it("another customer with the same total and day → none", () => {
    expect(one([row()], [fv({ customerIdentification: "1012345677" })])).toEqual({ kind: "none" });
  });
});

describe("matchExternalInvoices — date window (Colombia days)", () => {
  it.each(["2026-10-19", "2026-10-21"])("FV dated %s (±1 day) → matches", (date) => {
    expect(one([row()], [fv({ date })])).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it.each(["2026-10-18", "2026-10-22"])("FV dated %s (±2 days) → none", (date) => {
    expect(one([row()], [fv({ date })])).toEqual({ kind: "none" });
  });

  it("a 22:00 COT close is that day in Colombia, not the next UTC day", () => {
    // 2026-10-21T03:00Z = 2026-10-20 22:00 COT. UTC would make 2026-10-22 one day off; in COT it is two.
    const late = row({ finalizedAt: "2026-10-21T03:00:00.000Z" });
    expect(one([late], [fv({ date: "2026-10-22" })])).toEqual({ kind: "none" });
    expect(one([late], [fv({ date: "2026-10-19" })])).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it("an FV with an unreadable or impossible date is ignored", () => {
    expect(one([row()], [fv({ date: "20/10/2026" })])).toEqual({ kind: "none" });
    expect(one([row()], [fv({ date: "2026-02-30" })])).toEqual({ kind: "none" });
  });

  it("row without a usable finalization instant → document + total only, never «one»", () => {
    const names = ["FV-3-19861"];
    expect(one([row({ finalizedAt: null })], [fv({ date: "2026-10-01" })])).toEqual({ kind: "many", names });
    expect(one([row({ finalizedAt: "ayer" })], [fv()])).toEqual({ kind: "many", names });
  });
});

describe("matchExternalInvoices — collisions (never consumes an FV)", () => {
  it("two consultations, same customer, same day, same total → both ambiguous", () => {
    const rows = [row({ id: "A" }), row({ id: "B", finalizedAt: "2026-10-20T22:10:00.000Z" })];
    const result = match(rows, [fv()]);
    expect(result.get("A")).toEqual({ kind: "many", names: ["FV-3-19861"] });
    expect(result.get("B")).toEqual({ kind: "many", names: ["FV-3-19861"] });
  });

  it("…and with two FVs for them, still both ambiguous with both names", () => {
    const rows = [row({ id: "A" }), row({ id: "B" })];
    const result = match(rows, [fv(), fv({ name: "FV-3-19870" })]);
    expect(result.get("A")).toEqual({ kind: "many", names: ["FV-3-19861", "FV-3-19870"] });
    expect(result.get("B")).toEqual({ kind: "many", names: ["FV-3-19861", "FV-3-19870"] });
  });

  it("same customer and day, different totals → each row its own FV", () => {
    const rows = [row({ id: "A" }), row({ id: "B", total: 45000 })];
    const result = match(rows, [fv(), fv({ name: "FV-3-19870", total: 45000 })]);
    expect(result.get("A")).toEqual({ kind: "one", name: "FV-3-19861" });
    expect(result.get("B")).toEqual({ kind: "one", name: "FV-3-19870" });
  });

  it("one row, two FVs → ambiguous, sorted, without choosing", () => {
    expect(one([row()], [fv({ name: "FV-3-19870", date: "2026-10-21" }), fv()])).toEqual({
      kind: "many",
      names: ["FV-3-19861", "FV-3-19870"],
    });
  });

  it("an undated row (cached before F.2) does not make a dated row's FV ambiguous", () => {
    const result = match([row({ id: "A" }), row({ id: "OLD", finalizedAt: null })], [fv()]);
    expect(result.get("A")).toEqual({ kind: "one", name: "FV-3-19861" });
    expect(result.get("OLD")).toEqual({ kind: "many", names: ["FV-3-19861"] });
  });

  it("the same FV twice (overlapping pages) counts once", () => {
    expect(one([row()], [fv(), fv()])).toEqual({ kind: "one", name: "FV-3-19861" });
  });
});

describe("matchExternalInvoices — documents", () => {
  const NIT = "900123456"; // DV 8
  const nitRow = (customerIdentification: string) => row({ customerIdentification, isNit: true });
  it.each([
    ["Provet with hyphenated DV, Siigo base", "900123456-8", NIT],
    ["Provet with pasted DV, Siigo base", "9001234568", NIT],
    ["Provet base, Siigo with DV", NIT, "9001234568"],
    ["dots and spaces", "900.123.456 - 8", NIT],
  ])("NIT: %s → matches", (_label, provet, siigo) => {
    expect(one([nitRow(provet)], [fv({ customerIdentification: siigo })])).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it("NIT: a trailing digit that is not the DV is a different document → none", () => {
    expect(one([nitRow("900123456-3")], [fv({ customerIdentification: NIT })])).toEqual({ kind: "none" });
  });

  it("cédula: one digit more (even if it equals the DV) is another person → none", () => {
    // DV("1012345678") = 9: as a NIT these would be the same document; as cédulas they are two people.
    expect(one([row()], [fv({ customerIdentification: "10123456789" })])).toEqual({ kind: "none" });
    expect(one([row({ customerIdentification: "10123456789" })], [fv()])).toEqual({ kind: "none" });
    expect(one([row({ isNit: true })], [fv({ customerIdentification: "10123456789" })])).toEqual({
      kind: "one",
      name: "FV-3-19861",
    });
  });

  it.each(["", "—", "  "])("Provet document %j → none", (doc) => {
    expect(one([row({ customerIdentification: doc })], [fv()])).toEqual({ kind: "none" });
  });
});

describe("matchExternalInvoices — consumidor final (Q5)", () => {
  const GENERIC = "222222222222";
  it("both sides generic → «Posible…», never «Ya facturada»", () => {
    expect(one([row({ customerIdentification: GENERIC })], [fv({ customerIdentification: GENERIC })])).toEqual({
      kind: "many",
      names: ["FV-3-19861"],
    });
  });

  it("an FV made to consumidor final flags a registered customer's row by total + day", () => {
    expect(one([row()], [fv({ customerIdentification: GENERIC })])).toEqual({ kind: "many", names: ["FV-3-19861"] });
  });

  it("…but not with another total or outside the day window", () => {
    expect(one([row()], [fv({ customerIdentification: GENERIC, total: 90001 })])).toEqual({ kind: "none" });
    expect(one([row()], [fv({ customerIdentification: GENERIC, date: "2026-10-22" })])).toEqual({ kind: "none" });
  });

  it("a generic FV next to the customer's own FV → both listed, ambiguous", () => {
    const invoices = [fv(), fv({ name: "FV-3-19870", customerIdentification: GENERIC })];
    expect(one([row()], invoices)).toEqual({ kind: "many", names: ["FV-3-19861", "FV-3-19870"] });
  });
});

describe("matchExternalInvoices — app-made FVs", () => {
  it("an FV carrying the app's marker is excluded (invoice_claims covers it)", () => {
    const observations = `Consulta Provet #16471 · ${buildEmissionMarker("abc123")}`;
    expect(one([row()], [fv({ observations })])).toEqual({ kind: "none" });
  });

  it("…without making a hand-made FV next to it ambiguous", () => {
    const invoices = [fv({ name: "FV-3-19900", observations: "FEV:k1" }), fv()];
    expect(one([row()], invoices)).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it("a «FEV» without the marker shape does not exclude", () => {
    expect(one([row()], [fv({ observations: "FEV: pagada en efectivo" })])).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it("an excluded app FV is not «unreadable»", () => {
    expect(matchExternalInvoices([row()], [fv({ observations: "FEV:k1" })]).unreadable).toBe(0);
  });
});

describe("matchExternalInvoices — unreadable FVs are counted, never silently «none»", () => {
  it.each([
    ["no document", { customerIdentification: "" }],
    ["no name", { name: "  " }],
    ["date with time", { date: "2026-10-20T00:00:00" }],
    ["impossible date", { date: "2026-02-30" }],
    ["total not finite", { total: Number.NaN }],
  ])("%s → skipped and counted", (_label, over) => {
    const result = matchExternalInvoices([row()], [fv(over as Partial<SiigoIndexedInvoice>), fv({ name: "FV-3-2", total: 1 })]);
    expect(result.unreadable).toBe(1);
    expect(result.byRow.get("16471")).toEqual({ kind: "none" });
  });

  it("a clean listing → 0", () => {
    expect(matchExternalInvoices([row()], [fv()]).unreadable).toBe(0);
  });
});

describe("matchExternalInvoices — one result per row", () => {
  it("every row id gets an entry, including rows with nothing", () => {
    const result = match([row({ id: "A" }), row({ id: "B", total: 1 })], [fv()]);
    expect([...result.keys()]).toEqual(["A", "B"]);
    expect(result.get("B")).toEqual({ kind: "none" });
  });

  it("ambiguous names in FV-number order, not text order", () => {
    expect(one([row()], [fv(), fv({ name: "FV-3-9999" })])).toEqual({ kind: "many", names: ["FV-3-9999", "FV-3-19861"] });
  });
});
