import { describe, expect, it } from "vitest";
import { buildQuickEditDetailFromQueueRow, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import type { EmissionGate } from "@/mappers/emissionModeState";
import type { QueueStateWire } from "@/mappers/queueStateWire";
import { directEmissionBlockers, emissionBlockers, initialValues, type BlockerCode, type DirectContext } from "@/mappers/emissionEligibility";

/**
 * Plan O · O1 (`docs/PLAN_OPERACION_PRODUCCION.md` §1). A `pending` row (open sale in Provet) carries no lines on
 * purpose (`/api/consultations` skips Draft/Open rows), so D11/D13/D14 would be false alarms there: the only
 * reason is D4. Nothing is enabled: the row stays blocked by D4. `closed` rows are untouched.
 */
const OPEN: EmissionGate = { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: "confirmed" };
const PENDING_STATE: QueueStateWire = { state: "PENDIENTE", reason: null, message: null };
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 80 #45-23", city: "Barranquilla" };
const CTX: DirectContext = { gate: OPEN, documentTypeId: 1, sellerId: 2, unmappedItems: [] };

function row(over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow {
  return {
    id: "C1", clientId: "K1", clientName: "María José Pérez Gómez", clientDoc: "CC 123456789", customer: person, identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", items: [], patientName: "Firulais", total: 214900, paymentMethod: "Pendiente", provetStatus: "pending",
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: PENDING_STATE, ...over,
  };
}
const MISMATCH = { expectedTotal: 214900, itemsTotal: 0, deltaCents: 21490000 };
const codes = (r: ConsultationQueueRow, ctx: DirectContext = CTX): BlockerCode[] => directEmissionBlockers(r, ctx).map((b) => b.code);
const drawerCodes = (r: ConsultationQueueRow, ctx: DirectContext = CTX): BlockerCode[] => {
  const detail = buildQuickEditDetailFromQueueRow(r);
  return emissionBlockers({ ...ctx, detail, values: initialValues(detail, ctx) }).map((b) => b.code);
};

describe("O1 — pending rows: only «Sin finalizar en Provet»", () => {
  it("the queue: no D11/D13/D14 for a pending row with no lines, no fallback and a mismatch; D4 stays", () => {
    const c = codes(row({ totalMismatch: MISMATCH }));
    expect(c).toContain("D4");
    for (const gone of ["D11", "D13", "D14"] as const) expect(c).not.toContain(gone);
  });

  it("D4 still blocks: a pending row is never ready, even with every other condition met", () => {
    const c = codes(row({ customer: person }), { ...CTX, paymentMode: "credito", fallbackItemCode: "FB1" });
    expect(c).toEqual(["D4"]);
  });

  it("the drawer's rule gives the same on the pending detail (the drawer is reachable from the form-error note)", () => {
    const c = drawerCodes(row({ totalMismatch: MISMATCH }));
    expect(c).toContain("D4"); // never emittable from the drawer either
    for (const gone of ["D11", "D13", "D14"] as const) expect(c).not.toContain(gone);
  });

  it("drawer: a pending row with everything else in order is still blocked (D4), never emittable", () => {
    const r = row({ items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 214900 }] });
    const detail = buildQuickEditDetailFromQueueRow(r);
    const bs = emissionBlockers({ ...CTX, detail, values: { ...initialValues(detail, CTX), paymentMethod: "Efectivo" }, fallbackItemCode: "FB1" });
    expect(bs.map((b) => b.code)).toEqual(["D4"]);
  });

  it("form blockers still show on a pending row (client data is real)", () => {
    expect(codes(row({ email: "" }))).toEqual(expect.arrayContaining(["D4", "D20"]));
  });

  it("closed rows are identical to before: the same three fire", () => {
    const closed = row({ provetStatus: "closed", totalMismatch: MISMATCH });
    expect(codes(closed)).toEqual(expect.arrayContaining(["D11", "D13", "D14"]));
    expect(drawerCodes(closed)).toEqual(expect.arrayContaining(["D11", "D13", "D14"]));
  });

  it("detail carries the flag from the row", () => {
    expect(buildQuickEditDetailFromQueueRow(row()).provetPending).toBe(true);
    expect(buildQuickEditDetailFromQueueRow(row({ provetStatus: "closed" })).provetPending).toBeFalsy();
  });
});
