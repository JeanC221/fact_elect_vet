import { describe, it, expect } from "vitest";
import {
  sanitizeAuditEvent,
  describeInvoiceEmit,
  INVOICE_EMIT_CODE_OUTCOMES,
  describeAnnulmentEmit,
  describePartialCreditNoteEmit,
  ANNULMENT_EMIT_RULES,
  PARTIAL_CREDIT_NOTE_EMIT_RULES,
} from "./auditEvent";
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

describe("describeAnnulmentEmit (task 3.4)", () => {
  const request = { consultationId: " 4242 ", invoiceId: "INV-1", reason: "billing_error" };
  const failure = (status: number, code: string) =>
    describeAnnulmentEmit({ request, status, response: { error: { code, message: "datos del cliente 1234567890" } } });
  const created = (status: string, history: Record<string, unknown>) =>
    describeAnnulmentEmit({ request, status: 200, response: { id: "NC-1", cufe: "CUFE-NC", status, invoice: { id: "INV-1" }, history } });

  it("200 → ok: the credit note as document, the voided invoice as related_id, history flags", () => {
    expect(created("Accepted", { persisted: true, entry: { consultationId: "4242" }, annulledOriginal: { invoiceId: "INV-1", status: "Annulled" } })).toEqual({
      event: "annulment.emit", outcome: "ok", http_status: 200, code: "Accepted", consultation_id: "4242",
      related_id: "INV-1", document_id: "NC-1", detail: { persisted: true, annulledOriginal: true },
    });
  });

  it.each(["Rejected", "Draft"])("a %s credit note is still `ok` — the document exists; the DIAN verdict is the code", (dian) => {
    expect(created(dian, { persisted: true, annulledOriginal: null })).toMatchObject({
      outcome: "ok", code: dian, document_id: "NC-1", detail: { persisted: true, annulledOriginal: false },
    });
  });

  it("the handler threw → uncertain unhandled_exception", () => {
    expect(describeAnnulmentEmit({ request, status: null, response: undefined })).toMatchObject({
      outcome: "uncertain", code: "unhandled_exception", http_status: null, consultation_id: "4242", related_id: "INV-1",
    });
  });

  it.each(Object.entries(ANNULMENT_EMIT_RULES.blocked))("%s at its own status → blocked; at another → uncertain", (code, statuses) => {
    for (const status of statuses) expect(failure(status, code)).toMatchObject({ outcome: "blocked", code, http_status: status });
    expect(failure(500, code)?.outcome).toBe("uncertain");
  });

  it.each(ANNULMENT_EMIT_RULES.uncertain.map((code) => [code]))("%s → uncertain at any status, 4xx included", (code) => {
    for (const status of [400, 404, 409, 429, 500, 502, 504]) expect(failure(status, code)?.outcome).toBe("uncertain");
  });

  it.each([
    [400, "invalid_reference", "failed"], // Siigo refused the POST: claim released
    [422, "some_new_siigo_code", "failed"], // Siigo's codes are open-ended; any other 4xx is the POST's
    [429, "requests_limit", "failed"], // a reconciliation 429 surfaces as `default`
    [401, "default", "uncertain"], // the reconciliation GET failed: claim kept `annulling`
    [409, "ambiguous_reconciliation", "uncertain"],
    [504, "annulment_time_budget_exhausted", "uncertain"],
    [502, "request_timeout", "uncertain"], // the POST's own error, or a reconciliation that failed
    [502, "service_unavailable", "uncertain"],
    [503, "service_unavailable", "uncertain"],
    [502, "missing_credentials", "blocked"], // Siigo auth, before the claim
    [502, "auth_failed", "blocked"],
    [500, "default", "uncertain"],
  ])("%i %s → %s", (status, code, outcome) => {
    expect(failure(status, code)?.outcome).toBe(outcome);
  });

  it("a request the route's schema refuses → blocked, without its consultation or invoice text", () => {
    const bad = { consultationId: "María García 1234567890", invoiceId: "INV-1", reason: "billing_error", payload: {} };
    expect(describeAnnulmentEmit({ request: bad, status: 400, response: { error: { code: "invalid_payload" } } })).toMatchObject({
      outcome: "blocked", code: "invalid_payload", consultation_id: null, related_id: null,
    });
    expect(describeAnnulmentEmit({ request: undefined, status: 500, response: { error: { code: "default" } } })?.outcome).toBe("blocked");
  });

  it("never copies the error message, the CUFE or the reason", () => {
    const e = sanitizeAuditEvent({ ...failure(400, "invalid_reference"), actor_role: "admin" });
    const ok = sanitizeAuditEvent({ ...created("Accepted", { persisted: true, annulledOriginal: null }), actor_role: "admin" });
    expect(JSON.stringify([e, ok])).not.toMatch(/1234567890|CUFE-NC|billing_error/);
  });
});

describe("describePartialCreditNoteEmit (task 3.4)", () => {
  const payload = {
    document: { id: 162 }, date: "2026-10-04", invoice: "GUID-50", reason: 1,
    items: [{ code: "CONS-01", description: "Consulta", quantity: 1, taxed_price: 100.25 }],
    payments: [{ id: 5, value: 60.15 }, { id: 6, value: 40.1 }],
    stamp: { send: true }, mail: { send: false },
  };
  const request = { provetCreditNoteId: "60", payload };
  const failure = (status: number, code: string) =>
    describePartialCreditNoteEmit({ request, status, response: { error: { code, message: "datos del cliente 1234567890" } } });

  it("200 → ok: the credit note, the Provet credit note as related_id, Σ payments in cents, the consultation the route stored", () => {
    const response = {
      id: "NC-P1", cufe: "CUFE-P", status: "Accepted", provetCreditNoteId: "60",
      history: { persisted: true, entry: { consultationId: "7", patientName: "Luna", formSnapshot: { name: "María" } } },
    };
    expect(describePartialCreditNoteEmit({ request, status: 200, response })).toEqual({
      event: "partial_credit_note.emit", outcome: "ok", http_status: 200, code: "Accepted", consultation_id: "7",
      related_id: "60", document_id: "NC-P1", amount_cents: 10_025, detail: { persisted: true },
    });
  });

  it.each(["Rejected", "Draft"])("a %s credit note is still `ok` with the DIAN status as code", (dian) => {
    expect(describePartialCreditNoteEmit({ request, status: 200, response: { id: "NC-P1", status: dian, history: { persisted: false } } }))
      .toMatchObject({ outcome: "ok", code: dian, consultation_id: null, detail: { persisted: false } });
  });

  it("the handler threw → uncertain unhandled_exception", () => {
    expect(describePartialCreditNoteEmit({ request, status: null, response: undefined })).toMatchObject({
      outcome: "uncertain", code: "unhandled_exception", related_id: "60",
    });
  });

  it.each(Object.entries(PARTIAL_CREDIT_NOTE_EMIT_RULES.blocked))("%s at its own status → blocked; at another → uncertain", (code, statuses) => {
    for (const status of statuses) expect(failure(status, code)).toMatchObject({ outcome: "blocked", code, http_status: status });
    expect(failure(500, code)?.outcome).toBe("uncertain");
  });

  it.each(PARTIAL_CREDIT_NOTE_EMIT_RULES.uncertain.map((code) => [code]))("%s → uncertain at any status", (code) => {
    for (const status of [400, 409, 502, 504]) expect(failure(status, code)?.outcome).toBe("uncertain");
  });

  it.each([
    [400, "invalid_reference", "failed"], // Siigo refused the POST: claim released
    [429, "requests_limit", "failed"],
    [400, "invalid_payload", "failed"], // valid request: Siigo's own 400 (a 2xx it could not read is `credit_note_unknown`)
    [502, "credit_note_unknown", "uncertain"],
    [504, "credit_note_time_budget_exhausted", "uncertain"],
    [502, "request_timeout", "blocked"], // Provet read before the claim
    [502, "provet_unavailable", "blocked"],
    [502, "auth_failed", "blocked"], // Siigo auth before the claim
    [500, "default", "uncertain"],
  ])("%i %s → %s", (status, code, outcome) => {
    expect(failure(status, code)?.outcome).toBe(outcome);
  });

  it("the amount is recorded only past `blocked`: a refused payload keeps the client's figure out", () => {
    expect(failure(409, "payload_mismatch")).toMatchObject({ outcome: "blocked", amount_cents: null, related_id: "60" });
    expect(failure(400, "invalid_reference")).toMatchObject({ outcome: "failed", amount_cents: 10_025 });
    expect(failure(502, "credit_note_unknown")).toMatchObject({ outcome: "uncertain", amount_cents: 10_025 });
  });

  it.each([[401, "unauthorized"], [403, "forbidden"]])("the session guard's %i %s → blocked (never a Siigo refusal)", (status, code) => {
    expect(failure(status, code)?.outcome).toBe("blocked");
    expect(describeAnnulmentEmit({ request: undefined, status, response: { error: { code } } })?.outcome).toBe("blocked");
  });

  it("a request the route's schema refuses → blocked, without an amount or its id text", () => {
    expect(describePartialCreditNoteEmit({ request: { provetCreditNoteId: "María 1234567890" }, status: 400, response: { error: { code: "invalid_payload" } } }))
      .toMatchObject({ outcome: "blocked", code: "invalid_payload", related_id: null, amount_cents: null });
  });

  it("never copies the error message or customer fields of the history entry", () => {
    const ok = describePartialCreditNoteEmit({
      request, status: 200,
      response: { id: "NC-P1", status: "Accepted", history: { persisted: true, entry: { consultationId: "7", patientName: "Luna", formSnapshot: { name: "María" } } } },
    });
    const written = JSON.stringify([sanitizeAuditEvent({ ...ok, actor_role: "employee" }), sanitizeAuditEvent({ ...failure(400, "x"), actor_role: "employee" })]);
    expect(written).not.toMatch(/1234567890|Luna|María|CUFE/);
  });
});
