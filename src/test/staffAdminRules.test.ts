import { describe, expect, it } from "vitest";
import { sanitizeAuditEvent } from "@/mappers/auditEvent";
import {
  SYSTEM_ACTOR,
  deactivationVerdict,
  deletionVerdict,
  parseDisplayName,
  parseEmail,
  staffAuditParams,
  staffAuditRow,
  type StaffActor,
} from "@/mappers/staffAdminRules";

/**
 * U1 — the pure rules shared by `scripts/usuarios.ts` and the web panel:
 * who may be deactivated, and the audit row each change writes.
 */
const A = "0a0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const B = "7d0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const E = "9e0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const asAdmin = (userId: string): StaffActor => ({ kind: "admin", userId });

describe("deactivationVerdict", () => {
  it("unknown target, or already inactive", () => {
    expect(deactivationVerdict(null, [A, B], SYSTEM_ACTOR)).toBe("not_found");
    expect(deactivationVerdict({ id: E, role: "employee", active: false }, [A], SYSTEM_ACTOR)).toBe("already");
  });

  it("an employee can always be deactivated, even with a single admin", () => {
    expect(deactivationVerdict({ id: E, role: "employee", active: true }, [A], asAdmin(A))).toBe("deactivate");
  });

  it("never leaves the table without an active admin", () => {
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [A], SYSTEM_ACTOR)).toBe("last_admin");
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [], SYSTEM_ACTOR)).toBe("last_admin");
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [A, B], SYSTEM_ACTOR)).toBe("deactivate");
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [A, B], asAdmin(B))).toBe("deactivate");
    // Ids compare case-insensitively (pg returns lowercase; a caller may not).
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [A.toUpperCase()], SYSTEM_ACTOR)).toBe("last_admin");
  });

  it("an admin cannot deactivate themselves (the script, acting as system, is not a person)", () => {
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [A, B], asAdmin(A))).toBe("self");
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [A, B], asAdmin(A.toUpperCase()))).toBe("self");
    // Self wins over last-admin: it is the clearer reason.
    expect(deactivationVerdict({ id: A, role: "admin", active: true }, [A], asAdmin(A))).toBe("self");
  });
});

describe("staffAuditRow", () => {
  it("system actor: the script's 3 parameters, unchanged", () => {
    expect(staffAuditRow("staff.user_created", E, SYSTEM_ACTOR, "employee")).toEqual([
      "staff.user_created", E, JSON.stringify({ role: "employee" }),
    ]);
    expect(staffAuditParams("staff.password_reset", E)).toEqual(["staff.password_reset", E, null]);
  });

  it("admin actor: a 4th parameter with the acting admin's id, lowercased", () => {
    const params = staffAuditRow("staff.user_deactivated", E, asAdmin(A.toUpperCase()));
    expect(params).toEqual(["staff.user_deactivated", E, null, A]);
    const clean = sanitizeAuditEvent({
      event: "staff.user_deactivated", outcome: "ok", actor_role: "admin", related_id: E, actor_user_id: A,
    });
    expect(clean?.actor_user_id).toBe(A);
  });

  it("throws on an actor id the audit schema refuses (the transaction rolls back)", () => {
    expect(() => staffAuditRow("staff.user_reactivated", E, asAdmin("not-a-uuid"))).toThrow(/auditoría inválido/);
  });
});

describe("parseEmail / parseDisplayName", () => {
  it("are the script's rules", () => {
    expect(parseEmail(" Ana@X.co ")).toBe("ana@x.co");
    expect(parseEmail("ana‮@x.co")).toBeNull();
    expect(parseDisplayName(" Ana ")).toBe("Ana");
    expect(parseDisplayName("Ana​Pérez")).toBeNull();
  });
});

describe("deletionVerdict — las cuentas de administración no se eliminan", () => {
  it("cuenta que no existe", () => {
    expect(deletionVerdict(null, asAdmin(A))).toBe("not_found");
  });

  it("recepción y mapeo se pueden eliminar, activas o desactivadas", () => {
    for (const role of ["employee", "mapper"]) {
      expect(deletionVerdict({ id: E, role }, asAdmin(A))).toBe("delete");
    }
  });

  it("ninguna cuenta de administración, ni la de otra persona ni la propia", () => {
    expect(deletionVerdict({ id: B, role: "admin" }, asAdmin(A))).toBe("admin");
    expect(deletionVerdict({ id: A, role: "admin" }, asAdmin(A))).toBe("admin");
  });

  it("el actor no se elimina a sí mismo aunque su rol no sea admin (el id manda, sin mayúsculas)", () => {
    expect(deletionVerdict({ id: E, role: "employee" }, asAdmin(E.toUpperCase()))).toBe("self");
  });

  it("un rol ilegible no se elimina: falla cerrado", () => {
    expect(deletionVerdict({ id: E, role: "otro" }, asAdmin(A))).toBe("admin");
    expect(deletionVerdict({ id: E, role: undefined }, asAdmin(A))).toBe("admin");
  });
});
