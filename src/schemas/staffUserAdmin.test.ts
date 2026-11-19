import { describe, expect, it } from "vitest";
import { createStaffUserBodySchema, staffUserActionBodySchema, staffUserIdSchema } from "@/schemas/staffUserAdmin";

describe("U2 — createStaffUserBodySchema", () => {
  it("normalizes email and name like the script", () => {
    expect(createStaffUserBodySchema.parse({ email: "  Ana@Clinica.CO ", displayName: "  Ana Pérez ", role: "employee" })).toEqual({
      email: "ana@clinica.co", displayName: "Ana Pérez", role: "employee",
    });
  });

  it.each([
    ["bad email", { email: "sin-arroba", displayName: "Ana", role: "employee" }],
    ["invisible char in name", { email: "a@b.co", displayName: "Ana‮", role: "employee" }],
    ["empty name", { email: "a@b.co", displayName: "   ", role: "employee" }],
    ["unknown role", { email: "a@b.co", displayName: "Ana", role: "owner" }],
    ["extra key (a password)", { email: "a@b.co", displayName: "Ana", role: "employee", password: "x" }],
    ["missing role", { email: "a@b.co", displayName: "Ana" }],
  ])("refuses %s", (_label, body) => {
    expect(createStaffUserBodySchema.safeParse(body).success).toBe(false);
  });
});

describe("U2 — staffUserIdSchema / staffUserActionBodySchema", () => {
  it("accepts a uuid and lowercases it; refuses anything else", () => {
    expect(staffUserIdSchema.parse("0A0C1D2E-3F40-4A5B-8C6D-7E8F9A0B1C2D")).toBe("0a0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d");
    expect(staffUserIdSchema.safeParse("1 OR 1=1").success).toBe(false);
  });

  it("accepts the four actions only, with no extra key", () => {
    for (const action of ["reset", "deactivate", "reactivate", "revoke"]) {
      expect(staffUserActionBodySchema.safeParse({ action }).success).toBe(true);
    }
    expect(staffUserActionBodySchema.safeParse({ action: "delete" }).success).toBe(false);
    expect(staffUserActionBodySchema.safeParse({ action: "reset", role: "admin" }).success).toBe(false);
  });
});
