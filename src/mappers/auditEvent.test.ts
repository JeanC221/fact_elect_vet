import { describe, it, expect } from "vitest";
import { sanitizeAuditEvent, describeInvoiceEmit, INVOICE_EMIT_CODE_OUTCOMES } from "./auditEvent";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";

const base = { event: "invoice.emit", outcome: "ok", actor_role: "employee" } as const;

describe("sanitizeAuditEvent", () => {
  it("drops every detail key outside the allow-list", () => {
    const e = sanitizeAuditEvent({
      ...base,
      detail: { number: "FV-1", persisted: true, email: "a@b.co", identification: "123", name: "X", message: "m" },
    });
    expect(e?.detail).toEqual({ number: "FV-1", persisted: true });
  });

  it("drops invalid values of allowed keys and empty detail becomes null", () => {
    expect(sanitizeAuditEvent({ ...base, detail: { persisted: "yes", number: "x".repeat(101) } })?.detail).toBeNull();
  });

  it("carries no detail for events without an allow-list", () => {
    expect(sanitizeAuditEvent({ ...base, event: "other.thing", detail: { a: 1 } })?.detail).toBeNull();
  });

  it.each([
    [{ ...base, event: "Invoice" }],
    [{ ...base, event: "invoice" }],
    [{ ...base, event: "a.".concat("b".repeat(70)) }],
    [{ ...base, outcome: "maybe" }],
    [{ ...base, actor_role: "root" }],
    [null],
    ["x"],
  ])("returns null when a mandatory field fails (%#)", (input) => {
    expect(sanitizeAuditEvent(input)).toBeNull();
  });

  it("drops optional fields that violate the column limits instead of failing", () => {
    const e = sanitizeAuditEvent({
      ...base, code: "c".repeat(65), consultation_id: "c".repeat(101), amount_cents: 1.5, http_status: 200, document_id: "D1",
    });
    expect(e).toMatchObject({ code: null, consultation_id: null, amount_cents: null, http_status: 200, document_id: "D1" });
  });

  it("does not copy unknown top-level fields", () => {
    const e = sanitizeAuditEvent({ ...base, email: "a@b.co", message: "x" });
    expect(Object.keys(e!).sort()).not.toContain("email");
    expect(Object.keys(e!)).not.toContain("message");
  });
});

describe("describeInvoiceEmit (task 3.3)", () => {
  const payload = {
    ...mockSiigoInvoicePayloads[0],
    items: [{ code: "SERV-CG-01", description: "Consulta", quantity: 1, taxed_price: 80000.5 }],
    payments: [{ id: 5636, value: 50000.25 }, { id: 5637, value: 30000.25 }],
  };
  const request = { consultationId: " 9911 ", expectedTotal: 80000.5, payload };
  const failure = (status: number, code: string) =>
    describeInvoiceEmit({ request, status, response: { error: { code, message: "datos del cliente 1234567890" } } });

  it("200 → ok with the stamp status, document, number and history flag; amount = Σ payments in cents", () => {
    const response = { id: "INV-1", number: 501, status: "Accepted", cufe: "CUFE", customer: { identification: "1" }, history: { persisted: false, entry: { name: "X" } } };
    expect(describeInvoiceEmit({ request, status: 200, response })).toEqual({
      event: "invoice.emit", outcome: "ok", http_status: 200, code: "Accepted", consultation_id: "9911",
      document_id: "INV-1", amount_cents: 8_000_050, detail: { number: "501", persisted: false },
    });
  });

  it("the handler threw → uncertain unhandled_exception, no status", () => {
    expect(describeInvoiceEmit({ request, status: null, response: undefined })).toMatchObject({
      outcome: "uncertain", code: "unhandled_exception", http_status: null,
    });
  });

  it.each(Object.entries(INVOICE_EMIT_CODE_OUTCOMES))("%s at its own status → its outcome; at another → uncertain", (code, rule) => {
    const status = rule.status === "4xx" ? 400 : rule.status;
    expect(failure(status, code)).toMatchObject({ outcome: rule.outcome, code, http_status: status });
    expect(failure(rule.status === 500 ? 501 : 500, code)?.outcome).toBe("uncertain");
  });

  it.each([
    [400, "invalid_identification", "failed"],
    [422, "invalid_reference", "failed"],
    [429, "requests_limit", "failed"], // Siigo POST 429: claim released
    [502, "requests_limit", "blocked"], // Provet 429 before the claim
    [400, "duplicated_document", "uncertain"], // a document DOES exist
    [400, "already_exists", "uncertain"],
    [404, "default", "uncertain"], // also a reconciliation GET 4xx after an ambiguous POST
    [400, "invalid_payload", "uncertain"], // valid request: a Siigo 4xx or a 2xx Siigo answer that failed parsing
    [502, "request_timeout", "uncertain"], // also the Siigo POST timeout
    [502, "service_unavailable", "uncertain"],
    [500, "default", "uncertain"],
    [500, "unhandled_error", "uncertain"],
    [400, "documents_service", "uncertain"], // unknown code
    [409, "something_new", "uncertain"],
  ])("%i %s → %s", (status, code, outcome) => {
    expect(failure(status, code)?.outcome).toBe(outcome);
  });

  it("a request the route's schema refuses → blocked with no amount and no consultation (it may carry any text)", () => {
    const bad = { ...request, consultationId: "María García 1234567890", expectedTotal: "x" };
    expect(describeInvoiceEmit({ request: bad, status: 400, response: { error: { code: "invalid_payload" } } })).toMatchObject({
      outcome: "blocked", code: "invalid_payload", amount_cents: null, consultation_id: null,
    });
    expect(describeInvoiceEmit({ request: undefined, status: 500, response: { error: { code: "default" } } })).toMatchObject({
      outcome: "blocked", consultation_id: null,
    });
  });

  it("an unreadable request copy never turns a post-claim answer into `blocked`", () => {
    const answer = (status: number, code: string) => describeInvoiceEmit({ request: undefined, status, response: { error: { code } } });
    expect(answer(504, "emission_time_budget_exhausted")?.outcome).toBe("uncertain");
    expect(answer(409, "ambiguous_reconciliation")?.outcome).toBe("uncertain");
    expect(answer(400, "invalid_identification")?.outcome).toBe("failed");
  });

  it("never copies the error message or customer fields", () => {
    const e = sanitizeAuditEvent({ ...failure(400, "invalid_identification"), actor_role: "employee" });
    expect(JSON.stringify(e)).not.toContain("1234567890");
    expect(JSON.stringify(e)).not.toContain(payload.customer.identification);
  });
});
