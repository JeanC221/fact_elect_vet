import { describe, it, expect } from "vitest";
import type { ReconcileCode } from "./claimReconciliation";
import type { DianDecision } from "./dianStatus";
import {
  sanitizeAuditEvent,
  CLAIM_RECONCILE_CODES,
  RECONCILE_RUN_CODES,
  DIAN_REFRESH_CODES,
  describeInvoiceEmit,
  INVOICE_EMIT_CODE_OUTCOMES,
  describeAnnulmentEmit,
  describePartialCreditNoteEmit,
  describeInvoiceClaimRelease,
  CLAIM_RELEASE_REFUSALS,
  describeCreditNoteClaimRelease,
  describeCatalogMappingChange,
  describeEmissionModeChange,
  describeBillingStartChange,
  BILLING_START_REFUSALS,
  describeEditTakeover,
  describeHistoryRepair,
  describeLogin,
  describePasswordChanged,
  HISTORY_REPAIR_REFUSALS,
  CATALOG_MAPPING_REFUSALS,
  EMISSION_MODE_REFUSALS,
  CREDIT_NOTE_CLAIM_RELEASE_REFUSALS,
  UNHANDLED_EXCEPTION_CODE,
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
  // V2.3 — the audit row names the document key (the claim's), never the Provet consultation id.
  const request = { documentKey: "11260009911", invoiceId: "18", consultationId: " 9911 ", expectedTotal: 80000.5, payload };
  const failure = (status: number, code: string) =>
    describeInvoiceEmit({ request, status, response: { error: { code, message: "datos del cliente 1234567890" } } });

  it("200 → ok with the stamp status, document, number and history flag; amount = Σ payments in cents", () => {
    const response = { id: "INV-1", number: 501, status: "Accepted", cufe: "CUFE", customer: { identification: "1" }, history: { persisted: false, entry: { name: "X" } } };
    expect(describeInvoiceEmit({ request, status: 200, response })).toEqual({
      event: "invoice.emit", outcome: "ok", http_status: 200, code: "Accepted", consultation_id: "11260009911",
      document_id: "INV-1", amount_cents: 8_000_050, detail: { number: "501", persisted: false, origin: "drawer" },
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
    // Plan PC · PC2 — comprobante/vendedor of the payload vs `catalog_mapping`, before the claim.
    [409, "emission_setting_mismatch", "blocked"],
    [409, "missing_emission_setting", "blocked"], // T6: credito without its payment form
    [503, "missing_emission_setting", "blocked"], // PC2: comprobante/vendedor absent or unreadable
    [502, "missing_emission_setting", "uncertain"],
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

  it("a request the route's schema refuses → blocked with no amount; only its strictly-valid key is kept (2026-12-17)", () => {
    const bad = { ...request, consultationId: "María García 1234567890", expectedTotal: "x" };
    expect(describeInvoiceEmit({ request: bad, status: 400, response: { error: { code: "invalid_payload" } } })).toMatchObject({
      outcome: "blocked", code: "invalid_payload", amount_cents: null, consultation_id: "11260009911",
    });
    expect(describeInvoiceEmit({ request: { ...bad, documentKey: "María García" }, status: 400, response: { error: { code: "invalid_payload" } } })).toMatchObject({
      consultation_id: null,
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

  it.each([
    [undefined, "drawer"],
    ["drawer", "drawer"],
    ["direct", "direct"],
  ] as const)("E.2 — origin %s → detail.origin %s on ok, blocked, failed and uncertain; survives the sanitizer", (origin, expected) => {
    const req = origin === undefined ? request : { ...request, origin };
    const ok = describeInvoiceEmit({ request: req, status: 200, response: { id: "INV-1", number: 501, status: "Accepted", history: { persisted: true } } });
    expect(ok?.detail).toEqual({ number: "501", persisted: true, origin: expected });
    for (const [status, code, outcome] of [
      [409, "consultation_already_claimed", "blocked"], [409, "direct_emission_disabled", "blocked"], [400, "direct_not_eligible", "blocked"],
      [400, "invalid_identification", "failed"], [502, "emission_unverified", "uncertain"],
    ] as const) {
      const d = describeInvoiceEmit({ request: req, status, response: { error: { code } } });
      expect(d).toMatchObject({ outcome, code, detail: { origin: expected } });
      const stored = sanitizeAuditEvent({ ...d, actor_role: "employee" });
      expect(stored?.detail).toEqual({ origin: expected });
      expect(new TextEncoder().encode(JSON.stringify(stored?.detail)).length).toBeLessThanOrEqual(2048);
    }
    expect(describeInvoiceEmit({ request: req, status: null, response: undefined })?.detail).toEqual({ origin: expected });
  });

  it("E.2 — a request the schema refuses (an unknown origin) carries no origin", () => {
    const d = describeInvoiceEmit({ request: { ...request, origin: "robot" }, status: 400, response: { error: { code: "invalid_payload" } } });
    expect(d).toMatchObject({ outcome: "blocked", consultation_id: "11260009911" });
    // 2026-12-17 — the refused path is named; the value («robot») never is.
    expect(sanitizeAuditEvent({ ...d, actor_role: "employee" })?.detail).toEqual({ fields: ["origin"] });
  });

  it("E.2 — invoice.external_match_confirmed keeps origin; any other value is dropped", () => {
    const e = (origin: unknown) =>
      sanitizeAuditEvent({ event: "invoice.external_match_confirmed", outcome: "ok", actor_role: "employee", detail: { matches: ["FV-3-1"], origin } });
    expect(e("direct")?.detail).toEqual({ matches: ["FV-3-1"], origin: "direct" });
    expect(e("robot")?.detail).toEqual({ matches: ["FV-3-1"] });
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

describe("describeInvoiceClaimRelease (task 3.5)", () => {
  const query = { consultationId: " C-9 " };
  const err = (code: string) => ({ error: { code, message: "Esta consulta ya tiene una factura emitida ante la DIAN." } });

  it("200 released → ok with the prior state and invoice id; the consultation is the trimmed one the route used", () => {
    const response = { released: true, consultationId: "C-9", previousStatus: "annulling", previousInvoiceId: "INV-4" };
    expect(describeInvoiceClaimRelease({ request: undefined, query, status: 200, response })).toEqual({
      event: "claim.admin_release", outcome: "ok", http_status: 200, code: "released", consultation_id: "C-9",
      document_id: "INV-4", detail: { previousStatus: "annulling" },
    });
  });

  it("a release without prior state (null fields) is still `ok`; the sanitizer drops the null previousStatus", () => {
    const response = { released: true, consultationId: "C-9", previousStatus: null, previousInvoiceId: null };
    const described = describeInvoiceClaimRelease({ request: undefined, query, status: 200, response });
    expect(described).toMatchObject({ outcome: "ok", code: "released", document_id: null });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toBeNull();
  });

  it.each([
    [404, "claim_not_found", "not_found"],
    [409, "claim_emitted", "refused_emitted"],
    [409, "claim_annulment_unconfirmed", "refused_unconfirmed"],
    [401, "unauthorized", "unauthorized"],
    [403, "forbidden", "forbidden"],
  ])("%i %s → blocked / %s", (status, code, recorded) => {
    expect(describeInvoiceClaimRelease({ request: undefined, query, status, response: err(code) })).toEqual({
      event: "claim.admin_release", outcome: "blocked", http_status: status, code: recorded, consultation_id: "C-9",
    });
  });

  it("every refusal is listed at exactly one status", () => {
    expect(Object.fromEntries(Object.entries(CLAIM_RELEASE_REFUSALS).map(([k, v]) => [k, v.status]))).toEqual({
      claim_not_found: 404, claim_emitted: 409, claim_annulment_unconfirmed: 409, invalid_consultation_id: 400,
      claim_may_be_in_flight: 409, claim_not_proven_absent: 409, unauthorized: 401, forbidden: 403,
    });
  });

  it("400 → blocked, and a query the route refused is never recorded as a consultation", () => {
    for (const bad of [{}, { consultationId: "   " }, { consultationId: "x".repeat(101) }] as Record<string, string>[]) {
      expect(describeInvoiceClaimRelease({ request: undefined, query: bad, status: 400, response: err("invalid_consultation_id") }))
        .toMatchObject({ outcome: "blocked", code: "invalid_consultation_id", consultation_id: null });
    }
  });

  it.each([
    ["a 500 (the DELETE may have committed)", 500, err("default")],
    ["a refusal code at another status", 500, err("claim_emitted")],
    ["an unknown code", 409, err("something_new")],
    ["a 200 that does not say released", 200, {}],
    ["no readable body", 502, undefined],
  ])("%s → uncertain", (_label, status, response) => {
    expect(describeInvoiceClaimRelease({ request: undefined, query, status, response })).toMatchObject({ outcome: "uncertain" });
  });

  it("a handler exception → uncertain / unhandled_exception", () => {
    expect(describeInvoiceClaimRelease({ request: undefined, query, status: null, response: undefined })).toEqual({
      event: "claim.admin_release", outcome: "uncertain", http_status: null, code: UNHANDLED_EXCEPTION_CODE, consultation_id: "C-9",
    });
  });

  it("no query at all → no consultation, never a throw", () => {
    expect(describeInvoiceClaimRelease({ request: undefined, status: 404, response: err("claim_not_found") }))
      .toMatchObject({ outcome: "blocked", consultation_id: null });
  });
});

describe("describeCreditNoteClaimRelease (task 3.6)", () => {
  const query = { provetCreditNoteId: " 60 " };
  const err = (code: string) => ({ error: { code, message: "Esta nota crédito ya se emitió en Siigo." } });
  const releasedBody = (over: Record<string, unknown> = {}) => ({
    released: true, provetCreditNoteId: "60", previousStatus: "rejected", previousSiigoCreditNoteId: "NC-S-2", originalConsultationId: "7", ...over,
  });

  it("200 released → ok with the original consultation, the prior Siigo document and status; the credit note is the trimmed id the route used", () => {
    expect(describeCreditNoteClaimRelease({ request: undefined, query, status: 200, response: releasedBody() })).toEqual({
      event: "credit_note_claim.admin_release", outcome: "ok", http_status: 200, code: "released", related_id: "60",
      consultation_id: "7", document_id: "NC-S-2", detail: { previousStatus: "rejected" },
    });
  });

  it("a release without a Siigo document is still `ok`, with no document", () => {
    const described = describeCreditNoteClaimRelease({
      request: undefined, query, status: 200, response: releasedBody({ previousStatus: "pending", previousSiigoCreditNoteId: null }),
    });
    expect(described).toMatchObject({ outcome: "ok", document_id: null, consultation_id: "7", detail: { previousStatus: "pending" } });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toEqual({ previousStatus: "pending" });
  });

  it.each([
    [404, "claim_not_found", "not_found"],
    [409, "claim_resolved", "refused_resolved"],
    [400, "invalid_credit_note_id", "invalid_credit_note_id"],
    [401, "unauthorized", "unauthorized"],
    [403, "forbidden", "forbidden"],
  ])("%i %s → blocked / %s, never a consultation or document", (status, code, recorded) => {
    expect(describeCreditNoteClaimRelease({ request: undefined, query, status, response: err(code) })).toEqual({
      event: "credit_note_claim.admin_release", outcome: "blocked", http_status: status, code: recorded, related_id: "60",
    });
  });

  it("every refusal is listed at exactly one status", () => {
    expect(Object.fromEntries(Object.entries(CREDIT_NOTE_CLAIM_RELEASE_REFUSALS).map(([k, v]) => [k, v.status]))).toEqual({
      claim_not_found: 404, claim_resolved: 409, claim_may_be_in_flight: 409, invalid_credit_note_id: 400,
      unauthorized: 401, forbidden: 403,
    });
  });

  it("a query the route refused is never recorded as the credit note", () => {
    for (const bad of [{}, { provetCreditNoteId: "   " }, { provetCreditNoteId: "x".repeat(101) }] as Record<string, string>[]) {
      expect(describeCreditNoteClaimRelease({ request: undefined, query: bad, status: 400, response: err("invalid_credit_note_id") }))
        .toMatchObject({ outcome: "blocked", related_id: null });
    }
  });

  it.each([
    ["a 500 (the DELETE may have committed)", 500, err("default")],
    ["a refusal code at another status", 500, err("claim_resolved")],
    ["the invoice route's refusal code", 409, err("claim_emitted")],
    ["a 200 that does not say released", 200, {}],
    ["no readable body", 502, undefined],
  ])("%s → uncertain", (_label, status, response) => {
    expect(describeCreditNoteClaimRelease({ request: undefined, query, status, response })).toMatchObject({ outcome: "uncertain" });
  });

  it("a handler exception → uncertain / unhandled_exception", () => {
    expect(describeCreditNoteClaimRelease({ request: undefined, query, status: null, response: undefined })).toEqual({
      event: "credit_note_claim.admin_release", outcome: "uncertain", http_status: null, code: UNHANDLED_EXCEPTION_CODE, related_id: "60",
    });
  });

  it("non-string ids in the 200 are dropped, never stringified", () => {
    const response = releasedBody({ originalConsultationId: 7, previousSiigoCreditNoteId: { id: "x" } });
    expect(describeCreditNoteClaimRelease({ request: undefined, query, status: 200, response }))
      .toMatchObject({ outcome: "ok", consultation_id: null, document_id: null });
  });
});

describe("describeCatalogMappingChange (task 3.7)", () => {
  const request = { version: 3, items: [{ provetCode: "SERV-1", siigoProductId: "P-1" }], payments: [], sellerId: 62 };
  const err = (code: string) => ({ error: { code, message: "m" }, current: { items: [{ provetCode: "SERV-1" }], version: 9 } });

  it("200 → ok with versionFrom (request) and versionTo (response), nothing of the mapping", () => {
    const described = describeCatalogMappingChange({ request, status: 200, response: { ...request, version: 4 } });
    expect(described).toEqual({
      event: "config.catalog_mapping", outcome: "ok", http_status: 200, code: "saved", detail: { versionFrom: 3, versionTo: 4 },
    });
    expect(JSON.stringify(described)).not.toMatch(/SERV-1|P-1|62/);
  });

  it("P4/A2 T7: 200 that changes the payment mode or the credit id → the previous and new values (plan §2.3)", () => {
    const response = { ...request, version: 4, invoicePaymentMode: "credito", creditPaymentTypeId: 7001, previousInvoicePaymentMode: "contado", previousCreditPaymentTypeId: null };
    expect(describeCatalogMappingChange({ request, status: 200, response })).toEqual({
      event: "config.catalog_mapping", outcome: "ok", http_status: 200, code: "saved",
      detail: { versionFrom: 3, versionTo: 4, paymentModeFrom: "contado", paymentModeTo: "credito", creditPaymentTypeIdFrom: null, creditPaymentTypeIdTo: 7001 },
    });
  });

  it.each([
    ["unchanged", { invoicePaymentMode: "credito", creditPaymentTypeId: 7001, previousInvoicePaymentMode: "credito", previousCreditPaymentTypeId: 7001 }],
    ["without the previous values", { invoicePaymentMode: "credito", creditPaymentTypeId: 7001 }],
  ])("P4/A2 T7: 200 with the payment mode %s → versions only", (_label, fields) => {
    expect(describeCatalogMappingChange({ request, status: 200, response: { ...request, version: 4, ...fields } })?.detail).toEqual({ versionFrom: 3, versionTo: 4 });
  });

  it("Plan D · D3b: 200 that flips «Facturar directo» → previous and new value (the actor comes from withAudit)", () => {
    const response = { ...request, version: 4, directEmissionEnabled: true, previousDirectEmissionEnabled: false };
    expect(describeCatalogMappingChange({ request, status: 200, response })?.detail).toEqual({ versionFrom: 3, versionTo: 4, directEmissionFrom: false, directEmissionTo: true });
    const off = { ...request, version: 5, directEmissionEnabled: false, previousDirectEmissionEnabled: true };
    expect(describeCatalogMappingChange({ request, status: 200, response: off })?.detail).toEqual({ versionFrom: 3, versionTo: 5, directEmissionFrom: true, directEmissionTo: false });
  });

  it.each([
    ["unchanged", { directEmissionEnabled: true, previousDirectEmissionEnabled: true }],
    ["without the previous value", { directEmissionEnabled: true }],
  ])("Plan D · D3b: 200 with «Facturar directo» %s → versions only", (_label, fields) => {
    expect(describeCatalogMappingChange({ request, status: 200, response: { ...request, version: 4, ...fields } })?.detail).toEqual({ versionFrom: 3, versionTo: 4 });
  });

  it.each([[400, "credit_payment_type_required"], [400, "credit_payment_type_invalid"], [503, "payment_catalog_unavailable"]])(
    "P4/A2 T7: %i %s → blocked (refused before the UPDATE)",
    (status, code) => {
      expect(describeCatalogMappingChange({ request, status, response: err(code) })).toMatchObject({ outcome: "blocked", code });
    },
  );

  it.each([
    [400, "invalid_payload"], [409, "version_conflict"], [503, "storage_unavailable"], [401, "unauthorized"], [403, "forbidden"],
  ])("%i %s → blocked, only the version the client edited", (status, code) => {
    const described = describeCatalogMappingChange({ request, status, response: err(code) });
    expect(described).toEqual({
      event: "config.catalog_mapping", outcome: "blocked", http_status: status, code, detail: { versionFrom: 3 },
    });
    expect(JSON.stringify(described)).not.toMatch(/SERV-1|current/);
  });

  it("every refusal is listed at exactly one status", () => {
    expect(CATALOG_MAPPING_REFUSALS).toEqual({
      invalid_payload: 400, version_conflict: 409, credit_payment_type_required: 400, credit_payment_type_invalid: 400,
      payment_catalog_unavailable: 503, mapping_scope_forbidden: 403, storage_unavailable: 503, unauthorized: 401, forbidden: 403,
    });
  });

  it.each([
    ["a 500", 500, err("default")],
    ["a refusal code at another status", 500, err("version_conflict")],
    ["no readable body", 502, undefined],
  ])("%s → uncertain", (_label, status, response) => {
    expect(describeCatalogMappingChange({ request, status, response })).toMatchObject({ outcome: "uncertain" });
  });

  it("a handler exception → uncertain / unhandled_exception", () => {
    expect(describeCatalogMappingChange({ request, status: null, response: undefined })).toEqual({
      event: "config.catalog_mapping", outcome: "uncertain", http_status: null, code: UNHANDLED_EXCEPTION_CODE,
    });
  });

  it("non-numeric versions are dropped by the sanitizer, never stringified", () => {
    const described = describeCatalogMappingChange({ request: { version: "3" }, status: 200, response: { version: -1 } });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toBeNull();
  });
});

describe("describeBillingStartChange (F.1)", () => {
  const err = (code: string) => ({ error: { code, message: "m" } });
  const TO = "2026-10-21T13:00:00.000Z";

  it("200 → ok with the cutoff before and after, as the response echoes them", () => {
    const described = describeBillingStartChange({
      request: { billingStartAt: "2026-10-21T08:00:00-05:00" }, status: 200,
      response: { billingStartAt: TO, previousBillingStartAt: "2026-10-20T20:00:00.000Z", updatedAt: TO, updatedByName: "Jean" },
    });
    expect(described).toEqual({
      event: "config.billing_start", outcome: "ok", http_status: 200, code: "saved",
      detail: { from: "2026-10-20T20:00:00.000Z", to: TO },
    });
    // The person's name never reaches `detail` (the allow-list drops it too).
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toEqual({ from: "2026-10-20T20:00:00.000Z", to: TO });
  });

  it("the first save keeps from = null through the sanitizer", () => {
    const described = describeBillingStartChange({ request: {}, status: 200, response: { billingStartAt: TO, previousBillingStartAt: null } });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toEqual({ from: null, to: TO });
  });

  it.each([
    [400, "invalid_payload"], [400, "billing_start_out_of_range"], [401, "unauthorized"], [403, "forbidden"],
    [409, "billing_start_conflict"], [503, "settings_missing"], [503, "storage_unavailable"],
  ])(
    "%i %s → blocked, with the value that was asked for",
    (status, code) => {
      expect(describeBillingStartChange({ request: { billingStartAt: TO }, status, response: err(code) })).toEqual({
        event: "config.billing_start", outcome: "blocked", http_status: status, code, detail: { to: TO },
      });
    },
  );

  it("a refusal normalises the asked value to UTC, as the 200 stores it", () => {
    const described = describeBillingStartChange({ request: { billingStartAt: "2026-10-21T08:00:00-05:00" }, status: 400, response: err("billing_start_out_of_range") });
    expect(described?.detail).toEqual({ to: TO });
  });

  it("a refusal with a non-date value stores no detail", () => {
    const described = describeBillingStartChange({ request: { billingStartAt: "x".repeat(500) }, status: 400, response: err("invalid_payload") });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toBeNull();
  });

  it.each([[500, "storage_error"], [503, "invalid_payload"], [409, "unknown"], [400, "billing_start_conflict"]])("%i %s → uncertain", (status, code) => {
    expect(describeBillingStartChange({ request: {}, status, response: err(code) })?.outcome).toBe("uncertain");
  });

  it("a thrown handler → uncertain unhandled_exception", () => {
    expect(describeBillingStartChange({ request: {}, status: null, response: undefined })).toMatchObject({
      outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE,
    });
  });

  it("every refusal is listed at exactly one status", () => {
    expect(BILLING_START_REFUSALS).toEqual({
      invalid_payload: 400, billing_start_out_of_range: 400, billing_start_conflict: 409, settings_missing: 503,
      storage_unavailable: 503, unauthorized: 401, forbidden: 403,
    });
  });
});

describe("describeEmissionModeChange (task 3.7)", () => {
  const err = (code: string) => ({ error: { code, message: "m" } });

  it("200 → ok with the mode before and after (PC4), and nothing else of the configuration", () => {
    const described = describeEmissionModeChange({
      request: { mode: "production", expectedMode: "sandbox" }, status: 200,
      response: { mode: "production", previousMode: "sandbox", configured: { clientSecret: true }, updatedAt: "2026-01-01T00:00:00.000Z" },
    });
    expect(described).toEqual({
      event: "config.emission_mode", outcome: "ok", http_status: 200, code: "saved", detail: { from: "sandbox", to: "production" },
    });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toEqual({ from: "sandbox", to: "production" });
  });

  it("PC4 — `from` is null on the first save (no row before), and survives the sanitizer", () => {
    const described = describeEmissionModeChange({ request: undefined, status: 200, response: { mode: "sandbox", previousMode: null } });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toEqual({ from: null, to: "sandbox" });
  });

  it("PC4 — `from` is read from the 200, never from the request's expectedMode", () => {
    const described = describeEmissionModeChange({
      request: { mode: "production", expectedMode: "production" }, status: 200, response: { mode: "production", previousMode: "sandbox" },
    });
    expect(described?.detail).toEqual({ from: "sandbox", to: "production" });
  });

  it.each([[400, "invalid_payload"], [401, "unauthorized"], [403, "forbidden"], [409, "emission_mode_conflict"], [503, "config_corrupt"]])("%i %s → blocked, no mode", (status, code) => {
    expect(describeEmissionModeChange({ request: { mode: "production" }, status, response: err(code) })).toEqual({
      event: "config.emission_mode", outcome: "blocked", http_status: status, code,
    });
  });

  it("every refusal is listed at exactly one status", () => {
    expect(EMISSION_MODE_REFUSALS).toEqual({
      invalid_payload: 400, emission_mode_conflict: 409, config_corrupt: 503, unauthorized: 401, forbidden: 403,
    });
  });

  it.each([
    ["a 500 (the upsert may have committed)", 500, err("default")],
    ["a refusal code at another status", 500, err("invalid_payload")],
    ["no readable body", 502, undefined],
  ])("%s → uncertain, never the requested mode", (_label, status, response) => {
    const described = describeEmissionModeChange({ request: { mode: "production" }, status, response });
    expect(described).toMatchObject({ outcome: "uncertain" });
    expect(described).not.toHaveProperty("detail");
  });

  it("a handler exception → uncertain / unhandled_exception", () => {
    expect(describeEmissionModeChange({ request: { mode: "production" }, status: null, response: undefined })).toEqual({
      event: "config.emission_mode", outcome: "uncertain", http_status: null, code: UNHANDLED_EXCEPTION_CODE,
    });
  });

  it("a mode outside the enum is dropped by the sanitizer", () => {
    const described = describeEmissionModeChange({ request: undefined, status: 200, response: { mode: "other" } });
    expect(sanitizeAuditEvent({ ...described, actor_role: "admin" })?.detail).toBeNull();
  });
});

describe("describeHistoryRepair (task 3.8)", () => {
  const err = (code: string) => ({ error: { code, message: "m" } });
  const entry = { invoiceId: "NC-1", consultationId: "c-1", cufe: "secret-cufe", paymentMethod: "Efectivo" };

  it("200 repaired → ok with the kind, ids only", () => {
    expect(describeHistoryRepair({
      request: { documentId: "NC-1" }, status: 200, response: { outcome: "repaired", kind: "partial_credit_note", entry, annulledOriginal: null },
    })).toEqual({
      event: "history.repair", outcome: "ok", http_status: 200, code: "repaired", document_id: "NC-1", consultation_id: "c-1",
      detail: { kind: "partial_credit_note" },
    });
  });

  it("200 already_present → ok, no kind", () => {
    const d = describeHistoryRepair({ request: { documentId: "NC-1" }, status: 200, response: { outcome: "already_present", entry } });
    expect(d).toMatchObject({ outcome: "ok", code: "already_present" });
    expect(sanitizeAuditEvent({ ...d, actor_role: "admin" })?.detail).toBeNull();
  });

  it("every refusal is listed at exactly one status", () => {
    expect(HISTORY_REPAIR_REFUSALS).toEqual({
      invalid_payload: 400, history_repair_not_found: 404, history_repair_not_repairable: 409,
      history_repair_mismatch: 409, history_repair_claim_changed: 409, unauthorized: 401, forbidden: 403,
    });
  });

  it.each(Object.entries(HISTORY_REPAIR_REFUSALS))("%s at %i → blocked, the request's document", (code, status) => {
    expect(describeHistoryRepair({ request: { documentId: " D-1 " }, status, response: err(code) })).toEqual({
      event: "history.repair", outcome: "blocked", http_status: status, code, document_id: "D-1",
    });
  });

  it("a request the route refuses carries no document", () => {
    expect(describeHistoryRepair({ request: { documentId: "D", extra: 1 }, status: 400, response: err("invalid_payload") }))
      .toMatchObject({ document_id: null });
  });

  it.each([[502, "failed"], [504, "failed"], [500, "uncertain"], [409, "uncertain"]])("%i with an unlisted code → %s", (status, outcome) => {
    expect(describeHistoryRepair({ request: { documentId: "D" }, status, response: err("default") })).toMatchObject({ outcome, code: "default" });
  });

  it("a refusal code at another status → uncertain", () => {
    expect(describeHistoryRepair({ request: { documentId: "D" }, status: 500, response: err("history_repair_mismatch") }))
      .toMatchObject({ outcome: "uncertain" });
  });

  it("a handler exception → uncertain / unhandled_exception", () => {
    expect(describeHistoryRepair({ request: { documentId: "D" }, status: null, response: undefined })).toEqual({
      event: "history.repair", outcome: "uncertain", http_status: null, code: UNHANDLED_EXCEPTION_CODE, document_id: "D",
    });
  });
});

describe("describeLogin (task 3.9)", () => {
  it.each(["admin", "employee", "mapper"] as const)("role %s → auth.login ok with that role only", (role) => {
    const e = describeLogin(role, null);
    expect(e).toEqual({ event: "auth.login", outcome: "ok", actor_role: role, detail: { role }, actor_user_id: null });
    expect(sanitizeAuditEvent(e)).toMatchObject({ event: "auth.login", actor_role: role, detail: { role }, code: null, actor_user_id: null });
  });

  it("T8 (8.7): a person's login carries their staff_users id, lowercased", () => {
    const id = "0B9F8C1E-2D3A-4B5C-8D6E-7F8091A2B3C4";
    expect(sanitizeAuditEvent(describeLogin("employee", id))?.actor_user_id).toBe(id.toLowerCase());
  });
});

describe("describePasswordChanged (T8, 8.8)", () => {
  it.each(["admin", "employee", "mapper"] as const)("role %s → staff.password_changed by and about that person, no detail", (role) => {
    const id = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
    expect(sanitizeAuditEvent(describePasswordChanged(role, id))).toMatchObject({
      event: "staff.password_changed", outcome: "ok", actor_role: role, actor_user_id: id, related_id: id, detail: null, code: null,
    });
  });
});

describe("actor_user_id (T8, 8.7)", () => {
  it.each([["not-a-uuid"], [""], [42], ["0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4 "]])("drops %j to null, keeping the event", (value) => {
    const e = sanitizeAuditEvent({ event: "auth.login", outcome: "ok", actor_role: "admin", actor_user_id: value });
    expect(e).not.toBeNull();
    expect(e?.actor_user_id).toBeNull();
  });

  it("defaults to null when absent", () => {
    expect(sanitizeAuditEvent({ event: "auth.login", outcome: "ok", actor_role: "admin" })?.actor_user_id).toBeNull();
  });
});

describe("claim.reconcile / ops.reconcile_run (task 6.7)", () => {
  // Every code the mapper can produce is allowed, and nothing else (type-level, both ways).
  type Listed = (typeof CLAIM_RECONCILE_CODES)[number];
  const everyCodeListed: [ReconcileCode] extends [Listed] ? true : never = true;
  void everyCodeListed;

  it("keeps an allowed code and the allow-listed detail only", () => {
    const e = sanitizeAuditEvent({
      event: "claim.reconcile",
      outcome: "ok",
      actor_role: "system",
      code: "emitted",
      consultation_id: "C1",
      document_id: "INV-1",
      detail: { previousStatus: "pending", absentCount: 0, trigger: "cron", persisted: true, lastError: "secret" },
    });
    expect(e).toMatchObject({ code: "emitted", detail: { previousStatus: "pending", absentCount: 0, trigger: "cron", persisted: true } });
    expect(JSON.stringify(e)).not.toContain("secret");
  });

  it("drops a code outside the closed lists", () => {
    expect(sanitizeAuditEvent({ event: "claim.reconcile", outcome: "uncertain", actor_role: "system", code: "free text" })?.code).toBeNull();
    expect(sanitizeAuditEvent({ event: "ops.reconcile_run", outcome: "ok", actor_role: "system", code: "emitted" })?.code).toBeNull();
    expect(sanitizeAuditEvent({ event: "ops.reconcile_run", outcome: "ok", actor_role: "system", code: "siigo_cap" })?.code).toBe("siigo_cap");
    expect(CLAIM_RECONCILE_CODES).toHaveLength(14);
    expect(RECONCILE_RUN_CODES).toContain("database_unavailable");
  });

  it("history.repair keeps the pass's trigger and persistent flag (6.12 backoff) and drops an unknown trigger", () => {
    const base = { event: "history.repair", outcome: "blocked", actor_role: "admin" };
    expect(sanitizeAuditEvent({ ...base, detail: { trigger: "admin", persistent: true, kind: "invoice" } })?.detail).toEqual({
      trigger: "admin",
      persistent: true,
      kind: "invoice",
    });
    expect(sanitizeAuditEvent({ ...base, detail: { trigger: "manual" } })?.detail).toBeNull();
  });

  it("ops.reconcile_run keeps its counts and refuses an unknown trigger", () => {
    const e = sanitizeAuditEvent({
      event: "ops.reconcile_run",
      outcome: "ok",
      actor_role: "system",
      detail: { trigger: "cron", candidates: 3, decided: 1, skipped: 0, siigoRequests: 4, extra: 1 },
    });
    expect(e?.detail).toEqual({ trigger: "cron", candidates: 3, decided: 1, skipped: 0, siigoRequests: 4 });
    expect(sanitizeAuditEvent({ event: "ops.reconcile_run", outcome: "ok", actor_role: "system", detail: { trigger: "nope" } })?.detail).toBeNull();
  });
});

describe("dian.refresh / ops.reconcile_run DIAN counts (task 11.8)", () => {
  // Every decision code of 11.4 is listed (type-level).
  type Listed = (typeof DIAN_REFRESH_CODES)[number];
  const everyDecisionListed: [DianDecision["code"]] extends [Listed] ? true : never = true;
  void everyDecisionListed;

  it("keeps the allow-listed detail only: never the rejection text", () => {
    const e = sanitizeAuditEvent({
      event: "dian.refresh",
      outcome: "ok",
      actor_role: "system",
      code: "rejected",
      document_id: "INV-1",
      detail: { previousStatus: "Draft", statusRaw: "Rejected", trigger: "cron", kind: "invoice", errors: "NIT 900123456 no existe" },
    });
    expect(e).toMatchObject({ code: "rejected", detail: { previousStatus: "Draft", statusRaw: "Rejected", trigger: "cron", kind: "invoice" } });
    expect(JSON.stringify(e)).not.toContain("900123456");
  });

  it("drops a code outside the list, a status outside Draft/Rejected and a raw status over 50", () => {
    const base = { event: "dian.refresh", outcome: "uncertain", actor_role: "system" };
    expect(sanitizeAuditEvent({ ...base, code: "free text" })?.code).toBeNull();
    expect(sanitizeAuditEvent({ ...base, code: "not_found" })?.code).toBe("not_found");
    expect(sanitizeAuditEvent({ ...base, detail: { previousStatus: "Accepted", statusRaw: "x".repeat(51) } })?.detail).toBeNull();
    // 50 code points like `char_length`, not 50 UTF-16 units: an emoji status the row holds is kept.
    expect(sanitizeAuditEvent({ ...base, detail: { statusRaw: "😀".repeat(50) } })?.detail).toEqual({ statusRaw: "😀".repeat(50) });
  });

  it("ops.reconcile_run keeps the DIAN counts", () => {
    const e = sanitizeAuditEvent({ event: "ops.reconcile_run", outcome: "ok", actor_role: "system", detail: { trigger: "cron", dianChecked: 2, dianSiigoRequests: 3, dianStop: "siigo_cap" } });
    expect(e?.detail).toEqual({ trigger: "cron", dianChecked: 2, dianSiigoRequests: 3, dianStop: "siigo_cap" });
  });
});

describe("describeEditTakeover (task 5.6)", () => {
  const took = { held: true, consultationId: "c1", tookOver: true };

  it("a takeover that displaced someone → ok with the consultation the route echoed", () => {
    expect(describeEditTakeover({ request: { takeover: true }, status: 200, response: took })).toEqual({
      event: "queue.edit_takeover", http_status: 200, outcome: "ok", code: "taken_over", consultation_id: "c1",
    });
    const e = sanitizeAuditEvent({ ...describeEditTakeover({ request: { takeover: true }, status: 200, response: took }), actor_role: "employee" });
    expect(e).toMatchObject({ event: "queue.edit_takeover", consultation_id: "c1", detail: null });
  });

  it.each([
    ["a heartbeat", { request: {}, status: 200, response: took }],
    ["takeover not strictly true", { request: { takeover: "true" }, status: 200, response: took }],
    ["a release beacon", { request: { takeover: true }, query: { release: "1" }, status: 200, response: took }],
    ["nobody displaced", { request: { takeover: true }, status: 200, response: { ...took, tookOver: false } }],
    ["refused (held:false)", { request: { takeover: true }, status: 200, response: { held: false, consultationId: "c1" } }],
    ["another 503", { request: { takeover: true }, status: 503, response: { error: { code: "other" }, consultationId: "c1" } }],
    ["a 400", { request: { takeover: true }, status: 400, response: { error: { code: "invalid_device_id" } } }],
  ])("%s → nothing recorded", (_name, exchange) => {
    expect(describeEditTakeover(exchange)).toBeNull();
  });

  it("a handler that threw on a takeover → uncertain (the upsert may have committed)", () => {
    expect(describeEditTakeover({ request: { takeover: true }, status: null, response: undefined })).toEqual({
      event: "queue.edit_takeover", http_status: null, outcome: "uncertain", code: "unhandled_exception",
    });
  });

  it("a 503 edit_lock_unavailable on a takeover → uncertain: the abandoned upsert may still commit", () => {
    const response = { error: { code: "edit_lock_unavailable", message: "x" }, consultationId: "c1" };
    expect(describeEditTakeover({ request: { takeover: true }, status: 503, response })).toEqual({
      event: "queue.edit_takeover", http_status: 503, outcome: "uncertain", code: "edit_lock_unavailable", consultation_id: "c1",
    });
    expect(describeEditTakeover({ request: {}, status: 503, response })).toBeNull();
  });

  it("an echoed id the route would not accept is dropped", () => {
    const d = describeEditTakeover({ request: { takeover: true }, status: 200, response: { ...took, consultationId: "x".repeat(101) } });
    expect(d).toMatchObject({ outcome: "ok", consultation_id: null });
  });
});
