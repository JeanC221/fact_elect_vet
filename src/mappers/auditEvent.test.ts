import { describe, it, expect } from "vitest";
import { sanitizeAuditEvent } from "./auditEvent";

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
