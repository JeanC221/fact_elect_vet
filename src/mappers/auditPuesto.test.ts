import { describe, it, expect } from "vitest";
import { puestoFromDeviceId, puestoShape, withPuesto } from "./auditPuesto";
import { sanitizeAuditEvent } from "./auditEvent";

describe("PC8 — puesto in the audit", () => {
  it("takes the first 8 hex chars of a device id", () => {
    expect(puestoFromDeviceId("0123456789abcdef0123456789abcdef")).toBe("01234567");
    expect(puestoFromDeviceId("zz")).toBe("");
  });

  it("withPuesto adds a valid header only on fiscal events", () => {
    expect(withPuesto({ event: "invoice.emit", detail: { persisted: true } }, "01234567").detail).toEqual({ persisted: true, puesto: "01234567" });
    expect(withPuesto({ event: "annulment.emit", detail: null }, "01234567").detail).toEqual({ puesto: "01234567" });
    const login = { event: "auth.login", detail: { role: "admin" } };
    expect(withPuesto(login, "01234567")).toBe(login);
  });

  it("ignores a missing or malformed header (same object, no detail key added)", () => {
    for (const bad of [null, "", "0123456", "012345678", "ABCDEF01", "0123456g", "1.2.3.4"]) {
      const e = { event: "invoice.emit" };
      expect(withPuesto(e, bad)).toBe(e);
    }
  });

  it("puestoShape is empty for non-fiscal events", () => {
    expect(Object.keys(puestoShape("config.emission_mode"))).toEqual([]);
    expect(Object.keys(puestoShape("partial_credit_note.emit"))).toEqual(["puesto"]);
  });

  it("sanitizeAuditEvent keeps a valid puesto on fiscal events and drops anything else", () => {
    const base = { event: "invoice.emit", outcome: "ok", actor_role: "admin" };
    expect(sanitizeAuditEvent({ ...base, detail: { persisted: true, puesto: "01234567" } })?.detail).toEqual({ persisted: true, puesto: "01234567" });
    expect(sanitizeAuditEvent({ ...base, detail: { puesto: "10.0.0.1" } })?.detail).toBeNull();
    expect(sanitizeAuditEvent({ event: "config.emission_mode", outcome: "ok", actor_role: "admin", detail: { puesto: "01234567" } })?.detail).toBeNull();
  });
});
