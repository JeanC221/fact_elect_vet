import { describe, expect, it } from "vitest";
import { createStaffUserBodySchema, staffUserActionBodySchema, staffUserIdSchema } from "@/schemas/staffUserAdmin";

describe("U2 — createStaffUserBodySchema", () => {
  const PASS = "una clave larga";
  it("acepta el rol de mapeo", () => {
    expect(createStaffUserBodySchema.parse({ email: "m@clinica.co", displayName: "Mapeo Uno", role: "mapper", password: PASS })).toMatchObject({ role: "mapper" });
  });

  it("normalizes email and name like the script, and trims the password like «Cambiar contraseña»", () => {
    expect(createStaffUserBodySchema.parse({ email: "  Ana@Clinica.CO ", displayName: "  Ana Pérez ", role: "mapper", password: `  ${PASS}  ` })).toEqual({
      email: "ana@clinica.co", displayName: "Ana Pérez", role: "mapper", password: PASS,
    });
  });

  it("desde la web ya no se crea «Recepción» sola (employee): solo mapper o admin; las cuentas viejas siguen existiendo", () => {
    expect(createStaffUserBodySchema.safeParse({ email: "a@b.co", displayName: "Ana", role: "employee", password: PASS }).success).toBe(false);
    expect(createStaffUserBodySchema.safeParse({ email: "a@b.co", displayName: "Ana", role: "admin", password: PASS }).success).toBe(true);
  });

  it.each([
    ["bad email", { email: "sin-arroba", displayName: "Ana", role: "mapper", password: "una clave larga" }],
    ["invisible char in name", { email: "a@b.co", displayName: "Ana‮", role: "mapper", password: "una clave larga" }],
    ["empty name", { email: "a@b.co", displayName: "   ", role: "mapper", password: "una clave larga" }],
    ["unknown role", { email: "a@b.co", displayName: "Ana", role: "owner", password: "una clave larga" }],
    ["missing password", { email: "a@b.co", displayName: "Ana", role: "mapper" }],
    ["short password", { email: "a@b.co", displayName: "Ana", role: "mapper", password: "corta1234" }],
    ["password longer than 128", { email: "a@b.co", displayName: "Ana", role: "mapper", password: "a".repeat(129) }],
    ["extra key", { email: "a@b.co", displayName: "Ana", role: "mapper", password: "una clave larga", active: false }],
    ["missing role", { email: "a@b.co", displayName: "Ana", password: "una clave larga" }],
  ])("refuses %s", (_label, body) => {
    expect(createStaffUserBodySchema.safeParse(body).success).toBe(false);
  });
});

describe("U2 — staffUserIdSchema / staffUserActionBodySchema", () => {
  it("accepts a uuid and lowercases it; refuses anything else", () => {
    expect(staffUserIdSchema.parse("0A0C1D2E-3F40-4A5B-8C6D-7E8F9A0B1C2D")).toBe("0a0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d");
    expect(staffUserIdSchema.safeParse("1 OR 1=1").success).toBe(false);
  });

  it("accepts the three actions only, with no extra key; «reset» (random temporary password) no longer exists", () => {
    for (const action of ["deactivate", "reactivate", "revoke"]) {
      expect(staffUserActionBodySchema.safeParse({ action }).success).toBe(true);
    }
    expect(staffUserActionBodySchema.safeParse({ action: "purge" }).success).toBe(false);
    expect(staffUserActionBodySchema.safeParse({ action: "reset" }).success).toBe(false);
    expect(staffUserActionBodySchema.safeParse({ action: "revoke", role: "admin" }).success).toBe(false);
  });
});

describe("UP2 — unlock / rename", () => {
  it("unlock takes no extra key; rename needs a valid displayName (normalized)", () => {
    expect(staffUserActionBodySchema.safeParse({ action: "unlock" }).success).toBe(true);
    expect(staffUserActionBodySchema.safeParse({ action: "unlock", displayName: "x" }).success).toBe(false);
    expect(staffUserActionBodySchema.parse({ action: "rename", displayName: "  Ana Pérez " })).toEqual({
      action: "rename", displayName: "Ana Pérez",
    });
  });

  it.each([
    ["missing", { action: "rename" }],
    ["empty", { action: "rename", displayName: "   " }],
    ["too long", { action: "rename", displayName: "a".repeat(81) }],
    ["invisible char", { action: "rename", displayName: "Ana‮" }],
    ["not a string", { action: "rename", displayName: 5 }],
    ["extra key", { action: "rename", displayName: "Ana", role: "admin" }],
    ["displayName on revoke", { action: "revoke", displayName: "Ana" }],
  ])("refuses rename: %s", (_l, body) => {
    expect(staffUserActionBodySchema.safeParse(body).success).toBe(false);
  });
});


describe("delete (eliminar una cuenta)", () => {
  it("es una acción sin carga: acepta {action: delete} y rechaza claves de más", () => {
    expect(staffUserActionBodySchema.safeParse({ action: "delete" }).success).toBe(true);
    expect(staffUserActionBodySchema.safeParse({ action: "delete", role: "admin" }).success).toBe(false);
  });
});

describe("setPassword (the admin chooses the password)", () => {
  const ok = (password: string) => staffUserActionBodySchema.safeParse({ action: "setPassword", password });
  it("accepts 10–128 characters and trims, like «Cambiar contraseña»", () => {
    expect(ok("  mi clave larga  ")).toMatchObject({ success: true, data: { password: "mi clave larga" } });
    expect(ok("a".repeat(128)).success).toBe(true);
    expect(ok("🐶".repeat(10)).success).toBe(true);
  });
  it.each([["short", "corta1234"], ["only blanks", " ".repeat(12)], ["too long", "a".repeat(129)]])("refuses %s", (_l, password) => {
    expect(ok(password).success).toBe(false);
  });
  it("refuses a missing password and extra keys", () => {
    expect(staffUserActionBodySchema.safeParse({ action: "setPassword" }).success).toBe(false);
    expect(staffUserActionBodySchema.safeParse({ action: "setPassword", password: "una clave larga", role: "admin" }).success).toBe(false);
    expect(staffUserActionBodySchema.safeParse({ action: "revoke", password: "una clave larga" }).success).toBe(false);
  });
});
