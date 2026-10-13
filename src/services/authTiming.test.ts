import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * D1 — account-enumeration resistance, asserted by counting work rather than by
 * measuring time.
 *
 * The risk this file exists for: scrypt is ~100ms by design, so an
 * `authenticate` that derives ONLY when the email matched answers an unknown
 * address in ~0ms and a known one in ~100ms. That gap is trivially measurable
 * over the network and turns the login form into an oracle for which addresses
 * exist. The pre-D1 code did not have that gap — it always computed one SHA-256
 * — so introducing it while "improving" the hashing would have been a
 * regression smuggled in behind a fix.
 *
 * A timing assertion would be flaky in CI. Counting derivations is exact and
 * tests the same property: one derivation per attempt, always.
 *
 * Lives in its own file because `vi.mock` is hoisted and file-scoped, and the
 * rest of `auth.test.ts` needs the REAL hashing.
 */
const { verifyPasswordSpy, db } = vi.hoisted(() => ({
  verifyPasswordSpy: vi.fn(async (_password: string, _stored: string) => false),
  db: { rows: [] as Record<string, unknown>[], fail: null as Error | null },
}));

// T8 (8.7): `staff_users` (by email), rows set per test; writes succeed.
vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: async ({ text, values }: { text: string; values: unknown[] }) => {
      if (db.fail) throw db.fail;
      if (!text.startsWith("SELECT")) return { rows: [], rowCount: 1 };
      const rows = db.rows.filter((r) => r.email === values[0] || r.id === values[0]);
      return { rows, rowCount: rows.length };
    },
  }),
}));

vi.mock("@/services/passwordHash", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/passwordHash")>();
  return { ...actual, verifyPassword: verifyPasswordSpy };
});

const { authenticate } = await import("@/services/auth");
const { SCRYPT_PARAMS } = await import("@/services/passwordHash");
const { clearStaffUserCache } = await import("@/services/staffUserStore");
const { staffRow } = await import("@/test/staffSession");

const ADMIN_SCRYPT_HASH =
  "scrypt.16384.8.1.3J0Eb9fjvJjCDl-_y17rLw.UCgIE4eGYZoZ_Flx255wVFWOZLBp1-6k_uEOkST86Po";
const EMPLOYEE_SCRYPT_HASH =
  "scrypt.16384.8.1.QVdYV9aeRD4EfcHDavXZPQ.eMzVfxSepX5ikAfXznPYQ_rsQUdeu-nYKyIsXxIeUr8";

describe("authenticate — constant work regardless of whether the email exists (D1)", () => {
  beforeEach(() => {
    verifyPasswordSpy.mockReset();
    verifyPasswordSpy.mockResolvedValue(false);
    db.rows = [];
    db.fail = null;
    clearStaffUserCache();
    process.env.JWT_SECRET = "test-secret-key-0123456789";
    process.env.EMPLOYEE_EMAIL = "recepcion@vet.com";
    process.env.EMPLOYEE_PASSWORD_HASH = EMPLOYEE_SCRYPT_HASH;
    process.env.ADMIN_EMAIL = "admin@vet.com";
    process.env.ADMIN_PASSWORD_HASH = ADMIN_SCRYPT_HASH;
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.EMPLOYEE_EMAIL;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
    delete process.env.LEGACY_SHARED_LOGIN;
  });

  it("derives exactly once for an email that does NOT exist", async () => {
    await expect(authenticate("desconocido@vet.com", "whatever123")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
  });

  it("derives exactly once for an email that DOES exist", async () => {
    await expect(authenticate("admin@vet.com", "whatever123")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
  });

  it("derives exactly once for the receptionist address too", async () => {
    await expect(authenticate("recepcion@vet.com", "whatever123")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
  });

  it("does not check the password against BOTH stored hashes when one matches", async () => {
    // Deriving twice would be the mirror-image leak: a known address would cost
    // double the work of an unknown one.
    await expect(authenticate("admin@vet.com", "whatever123")).rejects.toBeTruthy();
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
    expect(verifyPasswordSpy).toHaveBeenCalledWith("whatever123", ADMIN_SCRYPT_HASH);
  });

  // ── T8 (8.7): every branch of the per-person login ────────────────────────

  /** The hash the (only) derivation ran against. */
  const derivedAgainst = () => {
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
    return verifyPasswordSpy.mock.calls[0][1];
  };
  const { N, r, p } = SCRYPT_PARAMS;
  const decoyShape = new RegExp(`^scrypt\\.${N}\\.${r}\\.${p}\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}$`);

  it("unknown email (not in the table, not shared) ⇒ one derivation against a decoy at the CURRENT parameters", async () => {
    await expect(authenticate("nadie@clinica.co", "whatever123")).rejects.toMatchObject({ code: "invalid_credentials" });
    const stored = derivedAgainst();
    expect(stored).toMatch(decoyShape);
    expect([ADMIN_SCRYPT_HASH, EMPLOYEE_SCRYPT_HASH]).not.toContain(stored);
  });

  it("the decoy is built once per instance (no derivation to make it, same value every time)", async () => {
    await authenticate("a@clinica.co", "whatever123").catch(() => undefined);
    await authenticate("b@clinica.co", "whatever123").catch(() => undefined);
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(2);
    expect(verifyPasswordSpy.mock.calls[0][1]).toBe(verifyPasswordSpy.mock.calls[1][1]);
  });

  it("deactivated person ⇒ one derivation, against the decoy and NOT their hash", async () => {
    db.rows = [staffRow({ active: false })];
    await expect(authenticate("ana@clinica.co", "whatever123")).rejects.toMatchObject({ code: "invalid_credentials" });
    const stored = derivedAgainst();
    expect(stored).toMatch(decoyShape);
    expect(stored).not.toBe(staffRow().password_hash);
  });

  it("active person, wrong password ⇒ one derivation against their hash", async () => {
    db.rows = [staffRow()];
    await expect(authenticate("ana@clinica.co", "whatever123")).rejects.toMatchObject({ code: "invalid_credentials" });
    expect(derivedAgainst()).toBe(staffRow().password_hash);
  });

  it("active person, right password ⇒ one verifyPassword (no rehash due at the current cost)", async () => {
    db.rows = [staffRow()];
    verifyPasswordSpy.mockResolvedValue(true);
    await expect(authenticate("ana@clinica.co", "whatever123")).resolves.toMatchObject({ userId: staffRow().id });
    expect(derivedAgainst()).toBe(staffRow().password_hash);
  });

  it("shared email with LEGACY_SHARED_LOGIN=off ⇒ one derivation, against the decoy", async () => {
    process.env.LEGACY_SHARED_LOGIN = "off";
    verifyPasswordSpy.mockResolvedValue(true); // even the right password: the pair is not a candidate
    await expect(authenticate("admin@vet.com", "whatever123")).rejects.toMatchObject({ code: "invalid_credentials" });
    expect(derivedAgainst()).toMatch(decoyShape);
  });

  it("staff_users unreadable ⇒ NO derivation (answered before; the attempt is not counted)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.fail = new Error("connect ECONNREFUSED");
    await expect(authenticate("ana@clinica.co", "whatever123")).rejects.toMatchObject({ code: "store_unavailable" });
    expect(verifyPasswordSpy).not.toHaveBeenCalled();
  });
});
