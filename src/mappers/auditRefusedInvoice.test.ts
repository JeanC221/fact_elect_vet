import { describe, it, expect } from "vitest";
import { describeInvoiceEmit, sanitizeAuditEvent } from "./auditEvent";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";

/**
 * Production 2026-11-27 → 2026-12-14: 17 `invoice.emit` rows `blocked
 * invalid_payload` with `consultation_id` NULL, so which visit each refusal
 * belonged to could not be told (the Vercel log that held the Zod detail is
 * kept one hour). The refused request's `documentKey` passes its own strict
 * schema (11 digits, never free text), so it is recorded; the refusal's field
 * paths (never their values) go in `detail.fields`.
 */
const payload = {
  ...mockSiigoInvoicePayloads[0],
  items: [{ code: "VAC-FREE-01", description: "PureVax", quantity: 1, price: 0, tax_base: 0, taxpayer: "Company" }],
  payments: [{ id: 5636, value: 1 }],
};
const request = { documentKey: "11260012622", invoiceId: "18", consultationId: "12622", expectedTotal: 1, payload };
const refused = (body: unknown) =>
  describeInvoiceEmit({ request: body, status: 400, response: { error: { code: "invalid_payload", message: "Payload inválido para Siigo: x" } } });

describe("describeInvoiceEmit — a request the route's schema refuses", () => {
  it("records the strictly-valid document key and the refused field paths", () => {
    const event = refused(request);
    expect(event).toMatchObject({ outcome: "blocked", code: "invalid_payload", consultation_id: "11260012622", amount_cents: null });
    expect(event?.detail).toEqual({ fields: ["payload.items.0.tax_base"] });
  });

  it("the stored row keeps both (the detail allow-list accepts `fields`)", () => {
    const stored = sanitizeAuditEvent({ ...refused(request), actor_role: "employee" });
    expect(stored?.consultation_id).toBe("11260012622");
    expect(stored?.detail).toEqual({ fields: ["payload.items.0.tax_base"] });
  });

  it("an invalid document key is still never recorded (it may carry any text)", () => {
    expect(refused({ ...request, documentKey: "María García 1234567890" })?.consultation_id).toBeNull();
    expect(refused(undefined)?.consultation_id).toBeNull();
  });

  it("never records a value, only paths; at most five", () => {
    const many = { ...request, invoiceId: "", consultationId: 5, expectedTotal: "secreto-123", payload: { ...payload, items: "no", payments: "no", date: 3 } };
    const fields = (refused(many)?.detail as { fields: string[] }).fields;
    expect(fields.length).toBeLessThanOrEqual(5);
    for (const f of fields) expect(f).toMatch(/^[A-Za-z_]\w*(\.(?:[A-Za-z_]\w*|\d+))*$/);
    expect(JSON.stringify(fields)).not.toContain("secreto");
  });

  it("a valid request keeps today's detail (no `fields`)", () => {
    const ok = { ...request, payload: { ...payload, items: [{ code: "SERV-CG-01", description: "Consulta", quantity: 1, taxed_price: 1 }] } };
    expect(describeInvoiceEmit({ request: ok, status: 400, response: { error: { code: "invalid_identification" } } })?.detail).toEqual({ origin: "drawer" });
  });
});
