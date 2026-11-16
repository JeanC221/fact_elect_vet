import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { buildQuickEditDetailFromQueueRow, sumQuickEditItems, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import type { EmissionGate } from "@/mappers/emissionModeState";
import type { QueueStateWire } from "@/mappers/queueStateWire";
import type { Blocker } from "@/mappers/emissionEligibility";
import { NOTE_MAX_CHARS, rowEmitReadiness, rowNote, type ReadinessContext } from "@/mappers/quickEmitReadiness";

/**
 * Plan D · D1 (`docs/PLAN_FACTURAR_DIRECTO.md` §8). The row's «¿lista?» reading wraps
 * `directEmissionBlockers` only: a row is `ready` iff the drawer opened on it, untouched,
 * has its «Emitir» enabled AND none of the queue-only conditions (D1–D7, D28) holds.
 */

const OPEN: EmissionGate = { mode: "production", modeConfirmed: true, canEmit: true, reason: "confirmed" };
const SANDBOX: EmissionGate = { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: "confirmed" };
const CLOSED: EmissionGate = { mode: "sandbox", modeConfirmed: false, canEmit: false, reason: "unconfirmed" };
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 80 #45-23", city: "Barranquilla" };
const ITEMS = [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 50000 }, { code: "P2", name: "Vacuna", quantity: 1, lineTotal: 35000 }];
const PENDING: QueueStateWire = { state: "PENDIENTE", reason: null, message: null };
const editing = (mine: boolean): QueueStateWire => ({ state: "EN_EDICION", reason: "editing_elsewhere", message: null, editing: { mine, role: "employee", until: "2026-10-31T16:00:00Z", name: "Ana" } });

function row(over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow {
  return {
    id: "C1", clientId: "K1", clientName: "María José Pérez Gómez", clientDoc: "CC 123456789", customer: person, identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", items: ITEMS, patientName: "Firulais", total: 85000, paymentMethod: "Pendiente", provetStatus: "closed",
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: PENDING, ...over,
  };
}

const SETTINGS = { gate: OPEN, documentTypeId: 1, sellerId: 2, unmappedItems: [] as const };
const CREDIT: ReadinessContext = { ...SETTINGS, paymentMode: "credito" };
const CASH: ReadinessContext = { ...SETTINGS, paymentMode: "contado" };
const DIRECT_ONLY = new Set(["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D28"]);

/** The drawer exactly as `page.tsx` mounts it on this row, nothing typed: is «Emitir» enabled? */
function drawerEnabled(r: ConsultationQueueRow, ctx: ReadinessContext): boolean {
  const props = {
    detail: buildQuickEditDetailFromQueueRow(r), isSubmitting: Boolean(ctx.isSubmitting), errorMessage: ctx.rejected ? "Rechazada." : null, errorCode: ctx.rejected ? "rejected" : null,
    gate: ctx.gate, documentTypeId: ctx.documentTypeId, sellerId: ctx.sellerId, unmappedItems: ctx.unmappedItems, fallbackItemCode: ctx.fallbackItemCode, emissionBlocked: ctx.emissionBlocked,
    paymentMode: ctx.paymentMode, defaultCity: ctx.defaultCity, rowState: r.queueState ?? null, queueStateStatus: "ok", onClose: () => {}, onSubmit: () => {},
  };
  const out = renderToStaticMarkup(createElement(QuickEditDrawer, props as never));
  const button = out.match(/<button[^>]*data-testid="emit-button"[^>]*>/)?.[0];
  return button !== undefined && !/\sdisabled=""/.test(button);
}

const BASE_CASES: [string, Partial<ConsultationQueueRow>, Partial<ReadinessContext>][] = [
  ["complete", {}, {}],
  ["D2 fuera de corte", { queueState: { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null } }, {}],
  ["D3 ya en Siigo", { externalMatch: { kind: "one", name: "FV-3-7" } }, {}],
  ["D4 sin finalizar", { provetStatus: "pending" }, {}],
  ["D5 estado sin verificar", { queueState: null }, {}],
  ["D6 facturada", { queueState: { state: "FACTURADO", reason: null, message: "Facturada" } }, {}],
  ["D6 emitiendo", { queueState: { state: "EN_PROCESO", reason: "emitting", message: "Ana la está emitiendo" } }, {}],
  ["D7 EN_EDICION ajeno", { queueState: editing(false) }, {}],
  ["EN_EDICION propio", { queueState: editing(true) }, {}],
  ["D8 retenida", {}, { emissionBlocked: true }],
  ["D9 rechazada", {}, { rejected: true }],
  ["D10 revertida", { fullyReversed: true, items: [{ ...ITEMS[0], lineTotal: 0 }], total: 0 }, {}],
  ["D11 totales", { totalMismatch: { expectedTotal: 90000, itemsTotal: 85000 } as never, total: 90000 }, {}],
  ["D12 nota crédito", { hasCreditNote: true }, {}],
  ["D13 descuadre", { total: 90000 }, {}],
  ["D14 sin líneas", { items: [], total: 0 }, {}],
  ["D15 sin mapear", {}, { unmappedItems: [{ name: "Vacuna", code: "P2", reason: "no_mapping" }] }],
  ["D16 sin vendedor", {}, { sellerId: undefined }],
  ["D17 modo", {}, { gate: CLOSED }],
  ["D18 sin apellidos", { customer: { ...person, lastName: "" }, clientName: "María" }, {}],
  ["D19 documento", { identificationNumber: "12" }, {}],
  ["D20 correo", { email: "" }, {}],
  ["D21 teléfono", { phone: "310" }, {}],
  ["D22 dirección", { customer: { ...person, street: "" } }, {}],
  ["D22 ciudad por defecto", { customer: { ...person, city: "Cali" } }, { defaultCity: "medellin" }],
  ["D24 total cero", { items: [{ ...ITEMS[0], lineTotal: 0 }], total: 0 }, {}],
  ["D25 enviando", {}, { isSubmitting: true }],
  ["D28 consumidor final", { identificationNumber: "222222222222" }, {}],
];
const TABLE = BASE_CASES.flatMap(([name, r, c]) => [[`${name} · crédito`, row(r), { ...CREDIT, ...c }], [`${name} · contado`, row(r), { ...CASH, ...c }]] as const);

describe("shared table: ready ⇔ untouched drawer enabled and no queue-only condition", () => {
  it.each(TABLE)("%s", (_, r, ctx) => {
    const read = rowEmitReadiness(r, ctx);
    const directOnly = read.blockers.some((b) => DIRECT_ONLY.has(b.code));
    expect(read.kind === "ready").toBe(drawerEnabled(r, ctx) && !directOnly);
  });

  it("the table has ready rows (credit) and many blocked ones", () => {
    const kinds = TABLE.map(([, r, ctx]) => rowEmitReadiness(r, ctx).kind);
    expect(kinds.filter((k) => k === "ready").length).toBeGreaterThanOrEqual(3);
    expect(kinds.filter((k) => k === "blocked").length).toBeGreaterThan(30);
  });
});

describe("credit is eligible, cash never is (V-3, V-4)", () => {
  it("credit: a complete row is ready, with no blocker", () => {
    const read = rowEmitReadiness(row(), CREDIT);
    expect(read.kind).toBe("ready");
    expect(read.blockers).toEqual([]);
    expect(read.note).toBeNull();
  });

  it("cash (and no mode at all): blocked by D23 alone, never a default payment", () => {
    for (const ctx of [CASH, SETTINGS]) {
      const read = rowEmitReadiness(row(), ctx);
      expect(read.kind).toBe("blocked");
      expect(read.blockers.map((b) => b.code)).toEqual(["D23"]);
    }
  });
});

describe("hidden and blocked kinds", () => {
  it.each([
    ["D1", row(), { ...CREDIT, viewOnly: true }],
    ["D2", row({ queueState: { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null } }), CREDIT],
    ["D3", row({ externalMatch: { kind: "one", name: "FV-3-7" } }), CREDIT],
  ] as const)("%s ⇒ hidden", (_, r, ctx) => {
    expect(rowEmitReadiness(r, ctx).kind).toBe("hidden");
  });

  it.each([
    ["totalMismatch", row({ totalMismatch: { expectedTotal: 90000, itemsTotal: 85000 } as never, total: 90000 }), "D11"],
    ["hasCreditNote", row({ hasCreditNote: true }), "D12"],
    ["fullyReversed", row({ fullyReversed: true, items: [{ ...ITEMS[0], lineTotal: 0 }], total: 0 }), "D10"],
    ["EN_EDICION ajeno", row({ queueState: editing(false) }), "D7"],
  ] as const)("%s ⇒ blocked (%s)", (_, r, code) => {
    const read = rowEmitReadiness(r, CREDIT);
    expect(read.kind).toBe("blocked");
    expect(read.blockers.map((b) => b.code)).toContain(code);
  });

  it("EN_EDICION held by this workstation ⇒ ready", () => {
    expect(rowEmitReadiness(row({ queueState: editing(true) }), CREDIT).kind).toBe("ready");
  });
});

describe("row note (§5, P5)", () => {
  it("drops what the status cell already says (D2–D7, D15) and the « · use Revisar» suffix", () => {
    const read = rowEmitReadiness(row({ provetStatus: "pending", email: "" }), { ...CREDIT, unmappedItems: [{ name: "Vacuna", code: "P2", reason: "no_mapping" }] });
    expect(read.blockers.map((b) => b.code)).toEqual(expect.arrayContaining(["D4", "D15", "D20"]));
    expect(read.note).toBe("Correo del cliente vacío o inválido");
  });

  it("joins reasons with « · » while they fit, the rest as «+N»", () => {
    expect(rowEmitReadiness(row({ email: "", phone: "310" }), CREDIT).note).toBe("Correo del cliente vacío o inválido · Teléfono del cliente incompleto");
    const many = rowEmitReadiness(row({ email: "", phone: "310", identificationNumber: "12", customer: { ...person, street: "" } }), CREDIT);
    expect(many.note!.length).toBeLessThanOrEqual(NOTE_MAX_CHARS);
    expect(many.note).toMatch(/ \+\d$/);
    expect(many.note!.startsWith("Documento del cliente inválido")).toBe(true);
    expect(many.noteReasons).toEqual(["Documento del cliente inválido", "Correo del cliente vacío o inválido", "Teléfono del cliente incompleto", "Falta dirección o ciudad del cliente"]);
  });

  it("the credit-note text loses « en Revisar»; consumidor final keeps its own note", () => {
    expect(rowEmitReadiness(row({ hasCreditNote: true }), CREDIT).note).toBe("Tiene nota crédito · confirme el neto");
    expect(rowEmitReadiness(row({ identificationNumber: "222222222222" }), CREDIT).note).toBe("Consumidor final");
  });

  it("no note when only status-cell reasons remain; the first reason is shown even if it alone exceeds the cap", () => {
    expect(rowEmitReadiness(row({ queueState: editing(false) }), CREDIT).note).toBeNull();
    const long: Blocker[] = [{ code: "D20", rowText: "x".repeat(NOTE_MAX_CHARS + 5) }, { code: "D21", rowText: "y" }];
    expect(rowNote(long).note).toBe(`${"x".repeat(NOTE_MAX_CHARS + 5)} +1`);
    expect(rowNote([{ code: "D25", rowText: "" }]).note).toBeNull();
  });

  it("repeated texts (D22 per fiscal field) count once", () => {
    const read = rowEmitReadiness(row({ customer: { ...person, street: "", city: "" } }), CREDIT);
    expect(read.blockers.filter((b) => b.code === "D22").length).toBe(2);
    expect(read.note).toBe("Falta dirección o ciudad del cliente");
  });
});

describe("focus = first blocker with a target", () => {
  it("email ⇒ the email field; fiscal ⇒ with the address block flag", () => {
    expect(rowEmitReadiness(row({ email: "", phone: "310" }), CREDIT).focus).toEqual({ target: "qe-email" });
    expect(rowEmitReadiness(row({ customer: { ...person, street: "" } }), CREDIT).focus).toEqual({ target: "qe-address", fiscal: true });
  });

  it("no target (D13) or ready ⇒ no focus", () => {
    expect(rowEmitReadiness(row({ total: 90000 }), CREDIT).focus).toBeUndefined();
    expect(rowEmitReadiness(row(), CREDIT).focus).toBeUndefined();
  });
});

describe("confirmation summary (§6)", () => {
  it("total = sum of the lines (not Provet's header), client, document, email, payment label, mode", () => {
    const r = row();
    expect(rowEmitReadiness(r, CREDIT).summary).toEqual({
      total: sumQuickEditItems(buildQuickEditDetailFromQueueRow(r).items), clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
      email: "a@b.co", phone: "3105550101", paymentLabel: "Crédito", mode: "production",
    });
    expect(rowEmitReadiness(r, CREDIT).summary.total).toBe(85000);
  });

  it("the name is the one the invoice carries (Provet's own halves / company name), not the shown one", () => {
    expect(rowEmitReadiness(row({ clientName: "Otro Nombre", customer: { ...person, firstName: "Ana", lastName: "Ruiz Gómez" } }), CREDIT).summary.clientName).toBe("Ana Ruiz Gómez");
    const company = { ...person, firstName: "", lastName: "", organizationName: "Veterinaria Los Andes SAS", customerType: "1" };
    expect(rowEmitReadiness(row({ clientName: "Veterinaria Los Andes SAS", customer: company }), CREDIT).summary.clientName).toBe("Veterinaria Los Andes SAS");
  });

  it("exposes the detail and untouched values the rule checked (credit label fixed)", () => {
    const read = rowEmitReadiness(row(), CREDIT);
    expect(read.values.paymentMethod).toBe("Crédito");
    expect(read.detail).toEqual(buildQuickEditDetailFromQueueRow(row()));
  });

  it("cash has no payment label (never ready); sandbox mode is reported", () => {
    expect(rowEmitReadiness(row(), CASH).summary.paymentLabel).toBeNull();
    expect(rowEmitReadiness(row(), { ...CREDIT, gate: SANDBOX }).summary.mode).toBe("sandbox");
  });
});

describe("signature (§4.1)", () => {
  const sig = (r: ConsultationQueueRow, ctx: ReadinessContext = CREDIT) => rowEmitReadiness(r, ctx).signature;
  const base = sig(row());

  it.each([
    ["total", row({ total: 86000 }), CREDIT],
    ["line amount", row({ items: [ITEMS[0], { ...ITEMS[1], lineTotal: 36000 }] }), CREDIT],
    ["line quantity", row({ items: [ITEMS[0], { ...ITEMS[1], quantity: 2 }] }), CREDIT],
    ["email", row({ email: "otro@b.co" }), CREDIT],
    ["phone", row({ phone: "3105550102" }), CREDIT],
    ["document number", row({ identificationNumber: "123456780" }), CREDIT],
    ["document type", row({ identificationType: "CE" }), CREDIT],
    ["name", row({ clientName: "María José Pérez" }), CREDIT],
    ["Provet name halves", row({ customer: { ...person, lastName: "Pérez" } }), CREDIT],
    ["street", row({ customer: { ...person, street: "Calle 81" } }), CREDIT],
    ["queue state", row({ queueState: editing(true) }), CREDIT],
    ["payment mode", row(), CASH],
    ["gate mode", row(), { ...CREDIT, gate: SANDBOX }],
    ["admin default fiscal responsibility", row(), { ...CREDIT, defaultFiscalResponsibility: "O-13" }],
    ["seller", row(), { ...CREDIT, sellerId: 3 }],
    ["FV document type id", row(), { ...CREDIT, documentTypeId: 9 }],
    ["fallback product", row(), { ...CREDIT, fallbackItemCode: "F1" }],
  ] as const)("changes with %s", (_, r, ctx) => {
    expect(sig(r, ctx)).not.toBe(base);
  });

  it("changes when the admin default city changes under a row whose Provet city is unmatched", () => {
    const r = row({ customer: { ...person, city: "Cali" } });
    expect(sig(r, { ...CREDIT, defaultCity: "medellin" })).not.toBe(sig(r, { ...CREDIT, defaultCity: "bogota" }));
  });

  it("does not change with another object carrying equal data (a poll)", () => {
    const clone = structuredClone(row());
    expect(clone).not.toBe(row());
    expect(sig(clone)).toBe(base);
    expect(sig(row({ createdAt: new Date("2026-10-30T15:00:00Z") }))).toBe(base);
  });
});
