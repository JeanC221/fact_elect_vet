import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/** `staff_users` behind the store (T8, 8.7): rows by email/id; writes recorded. */
const { db } = vi.hoisted(() => ({
  db: {
    rows: [] as Record<string, unknown>[],
    fail: null as Error | null,
    failWrites: null as Error | null,
    rehashApplies: true,
    calls: [] as Array<{ text: string; values: unknown[] }>,
  },
}));
vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: async ({ text, values }: { text: string; values: unknown[] }) => {
      db.calls.push({ text, values });
      if (db.fail) throw db.fail;
      if (text.startsWith("SELECT")) {
        const column = /WHERE email = \$1/.test(text) ? "email" : "id";
        const rows = db.rows.filter((r) => r[column] === values[0]);
        return { rows, rowCount: rows.length };
      }
      if (db.failWrites) throw db.failWrites;
      const row = db.rows.find((r) => r.id === values[0]);
      if (!row) return { rows: [], rowCount: 0 };
      if (/SET password_hash = \$2\s+WHERE id = \$1 AND password_hash = \$3/.test(text)) {
        if (!db.rehashApplies || row.password_hash !== values[2]) return { rows: [], rowCount: 0 };
        row.password_hash = values[1];
      }
      return { rows: [], rowCount: 1 };
    },
  }),
}));

import { AuthError, authenticate, recordLogin, verifySession } from "@/services/auth";
import { signSessionToken, verifySignedToken } from "@/services/jwt";
import { hashPassword, needsRehash, verifyPassword } from "@/services/passwordHash";
import { clearStaffUserCache, REHASH_STAFF_PASSWORD_SQL, RECORD_STAFF_LOGIN_SQL } from "@/services/staffUserStore";
import { STAFF_ID, staffRow } from "@/test/staffSession";

beforeEach(() => {
  db.rows = [];
  db.fail = null;
  db.failWrites = null;
  db.rehashApplies = true;
  db.calls = [];
  clearStaffUserCache();
});

/**
 * Real scrypt hashes, frozen so the suite exercises the stored format
 * production holds. Both at the pre-8.2 cost (N = 2^14), so a row holding one
 * is due a rehash:
 *   "Adm1n#2026" -> ADMIN_SCRYPT_HASH
 *   "S3gura#123" -> EMPLOYEE_SCRYPT_HASH
 * LEGACY_ADMIN_SHA256 is the pre-D1 SHA-256 of "Adm1n#2026": never accepted.
 */
const ADMIN_SCRYPT_HASH =
  "scrypt.16384.8.1.3J0Eb9fjvJjCDl-_y17rLw.UCgIE4eGYZoZ_Flx255wVFWOZLBp1-6k_uEOkST86Po";
const EMPLOYEE_SCRYPT_HASH =
  "scrypt.16384.8.1.QVdYV9aeRD4EfcHDavXZPQ.eMzVfxSepX5ikAfXznPYQ_rsQUdeu-nYKyIsXxIeUr8";
const LEGACY_ADMIN_SHA256 = "iL6Yk8-LKL5_uoAvc09ZYGMWJ_zi_1Hyzr74hhObOLc";

/** The variables of the removed shared login, as a deployment may still hold them. */
const SHARED_ENV = {
  ADMIN_EMAIL: "admin@vet.com",
  ADMIN_PASSWORD_HASH: ADMIN_SCRYPT_HASH,
  EMPLOYEE_EMAIL: "recepcion@vet.com",
  EMPLOYEE_PASSWORD_HASH: EMPLOYEE_SCRYPT_HASH,
} as const;

/**
 * T8 (8.20) — the shared env login is gone. A deployment that still carries
 * its variables (Jean deletes them from Vercel after this ships), with the
 * switch absent — which used to mean «on» — must neither log anyone in with
 * them nor accept a `legacy:*` token, and a broken value there must no longer
 * block anybody.
 */
describe("the shared env login (removed in 8.20)", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
    Object.assign(process.env, SHARED_ENV);
    delete process.env.LEGACY_SHARED_LOGIN;
  });
  afterEach(() => {
    for (const key of ["JWT_SECRET", "LEGACY_SHARED_LOGIN", ...Object.keys(SHARED_ENV)]) delete process.env[key];
    vi.restoreAllMocks();
  });

  it("an env pair no longer logs in: invalid_credentials, like any unknown email", async () => {
    for (const [email, password] of [["admin@vet.com", "Adm1n#2026"], ["recepcion@vet.com", "S3gura#123"]]) {
      await expect(authenticate(email, password)).rejects.toMatchObject({ code: "invalid_credentials" });
    }
    process.env.LEGACY_SHARED_LOGIN = "on";
    await expect(authenticate("admin@vet.com", "Adm1n#2026")).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("a broken env hash blocks nobody (it is not read)", async () => {
    process.env.ADMIN_PASSWORD_HASH = LEGACY_ADMIN_SHA256;
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const PASSWORD = "una frase larga de prueba";
    db.rows.push(staffRow({ password_hash: await hashPassword(PASSWORD) }));
    expect((await authenticate("ana@clinica.co", PASSWORD)).userId).toBe(STAFF_ID);
    expect(error).not.toHaveBeenCalled();
  });

  it.each(["admin", "employee"] as const)("a correctly signed legacy:%s token is refused, with no database read", async (role) => {
    const token = await signSessionToken({ sub: `legacy:${role}`, role, sv: "fingerprint", mcp: false, email: `${role}@vet.com` });
    expect(await verifySignedToken(token)).not.toBeNull(); // the signature is fine
    expect(await verifySession(token)).toBeNull(); // the session is not
    expect(db.calls).toHaveLength(0);
  });
});

/**
 * T8 (8.7, §13.2-D.4-5) — a person of `staff_users` logs in with their own
 * credentials (8.20: the only login).
 */
describe("authenticate — staff_users (T8, 8.7)", () => {
  const PASSWORD = "una frase larga de prueba";
  let currentHash: string;

  beforeAll(async () => {
    currentHash = await hashPassword(PASSWORD); // SCRYPT_PARAMS: no rehash due
  });

  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
    vi.restoreAllMocks();
  });

  function person(extra: Record<string, unknown> = {}) {
    const row = staffRow({ password_hash: currentHash, ...extra });
    db.rows.push(row);
    return row;
  }
  const writes = (sql: string) => db.calls.filter((c) => c.text === sql);

  it("logs a person in: their id, their role, a session that verifies (last_login_at is the caller's, after answering)", async () => {
    person();
    const result = await authenticate("  Ana@Clinica.CO ", PASSWORD);
    expect(result.userId).toBe(STAFF_ID);
    expect(result.admin).toBe(false);
    expect(result.role).toBe("employee");
    const payload = await verifySession(result.token);
    expect(payload).toMatchObject({ sub: STAFF_ID, role: "employee", mcp: false, email: "ana@clinica.co" });
    expect(db.calls.filter((c) => !c.text.startsWith("SELECT"))).toHaveLength(0);
  });

  it("recordLogin stamps last_login_at and never throws", async () => {
    person();
    await recordLogin(STAFF_ID);
    expect(writes(RECORD_STAFF_LOGIN_SQL)).toEqual([{ text: RECORD_STAFF_LOGIN_SQL, values: [STAFF_ID] }]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.failWrites = new Error("Query read timeout");
    await expect(recordLogin(STAFF_ID)).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith("[auth] no se pudo registrar last_login_at", "timeout");
  });

  it("an admin row ⇒ admin=true", async () => {
    person({ role: "admin" });
    const result = await authenticate("ana@clinica.co", PASSWORD);
    expect(result.admin).toBe(true);
    expect(result.role).toBe("admin");
    expect((await verifySession(result.token))?.admin).toBe(true);
  });

  it("a mapper row ⇒ role mapper, admin=false, a session that verifies as mapper", async () => {
    person({ role: "mapper" });
    const result = await authenticate("ana@clinica.co", PASSWORD);
    expect(result).toMatchObject({ admin: false, role: "mapper" });
    expect(await verifySession(result.token)).toMatchObject({ role: "mapper", admin: false });
  });

  it("must_change_password travels in the token (8.8 enforces it)", async () => {
    person({ must_change_password: true });
    const { token } = await authenticate("ana@clinica.co", PASSWORD);
    expect((await verifySession(token))?.mcp).toBe(true);
  });

  it("wrong password ⇒ invalid_credentials, nothing written", async () => {
    person();
    await expect(authenticate("ana@clinica.co", "otra frase cualquiera")).rejects.toMatchObject({ code: "invalid_credentials" });
    expect(db.calls.filter((c) => !c.text.startsWith("SELECT"))).toHaveLength(0);
  });

  it("a deactivated person with the RIGHT password gets the same answer as a wrong one", async () => {
    person({ active: false });
    const error = await authenticate("ana@clinica.co", PASSWORD).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AuthError);
    expect(error).toMatchObject({ code: "invalid_credentials", message: new AuthError("invalid_credentials").message });
    expect(db.calls.filter((c) => !c.text.startsWith("SELECT"))).toHaveLength(0);
  });

  it("an unknown email ⇒ invalid_credentials, after the same one derivation", async () => {
    person();
    await expect(authenticate("nadie@clinica.co", PASSWORD)).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("does not let one person's password unlock another's account", async () => {
    person();
    db.rows.push(staffRow({ id: "1b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4", email: "admin@clinica.co", role: "admin", password_hash: ADMIN_SCRYPT_HASH }));
    await expect(authenticate("admin@clinica.co", PASSWORD)).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("a row holding a pre-D1 SHA-256 hash never verifies, even with the right password", async () => {
    person({ password_hash: LEGACY_ADMIN_SHA256 });
    await expect(authenticate("ana@clinica.co", "Adm1n#2026")).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("JWT_SECRET unset ⇒ missing_credentials, before reading staff_users", async () => {
    delete process.env.JWT_SECRET;
    person();
    await expect(authenticate("ana@clinica.co", PASSWORD)).rejects.toMatchObject({ code: "missing_credentials" });
    expect(db.calls).toHaveLength(0);
  });

  it("a tampered token is refused", async () => {
    person();
    const { token } = await authenticate("ana@clinica.co", PASSWORD);
    expect(await verifySession(`${token.slice(0, -3)}AAA`)).toBeNull();
  });

  it("a row that fails the schema ⇒ invalid_credentials, even with the right password", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    person({ display_name: "Ana " });
    await expect(authenticate("ana@clinica.co", PASSWORD)).rejects.toMatchObject({ code: "invalid_credentials" });
  });

  it("staff_users unreadable ⇒ store_unavailable, for a person AND for an unknown email", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.fail = new Error("connect ECONNREFUSED");
    await expect(authenticate("ana@clinica.co", PASSWORD)).rejects.toMatchObject({ code: "store_unavailable" });
    await expect(authenticate("nadie@clinica.co", PASSWORD)).rejects.toMatchObject({ code: "store_unavailable" });
    expect(new AuthError("store_unavailable").message).toMatch(/No se pudo verificar el acceso/);
  });

  describe("rehash (§13.2-B)", () => {
    // ADMIN_SCRYPT_HASH is "Adm1n#2026" at the pre-8.2 cost (N = 2^14).
    it("re-derives a weaker hash at SCRYPT_PARAMS and binds the session to the NEW hash", async () => {
      const row = person({ password_hash: ADMIN_SCRYPT_HASH });
      const { token } = await authenticate("ana@clinica.co", "Adm1n#2026");
      const [call] = writes(REHASH_STAFF_PASSWORD_SQL);
      expect(call.values[0]).toBe(STAFF_ID);
      expect(call.values[2]).toBe(ADMIN_SCRYPT_HASH);
      const upgraded = call.values[1] as string;
      expect(needsRehash(upgraded)).toBe(false);
      expect(await verifyPassword("Adm1n#2026", upgraded)).toBe(true);
      expect(row.password_hash).toBe(upgraded);
      expect(await verifySession(token)).not.toBeNull();
    }, 20_000);

    it("someone changed the hash meanwhile ⇒ the session stays bound to the verified one (and dies with it)", async () => {
      db.rehashApplies = false;
      person({ password_hash: ADMIN_SCRYPT_HASH });
      const { token } = await authenticate("ana@clinica.co", "Adm1n#2026");
      expect(await verifySession(token)).not.toBeNull(); // the row still holds the verified hash
      db.rows[0].password_hash = currentHash; // the concurrent reset
      clearStaffUserCache();
      expect(await verifySession(token)).toBeNull();
    }, 20_000);

    it("a failed rehash never turns a correct login into a failure", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      db.failWrites = new Error("Query read timeout");
      person({ password_hash: ADMIN_SCRYPT_HASH });
      const { token, userId } = await authenticate("ana@clinica.co", "Adm1n#2026");
      expect(userId).toBe(STAFF_ID);
      db.failWrites = null;
      expect(await verifySession(token)).not.toBeNull();
      expect(console.error).toHaveBeenCalledWith("[auth] no se pudo actualizar el hash de la contraseña", "timeout");
    }, 20_000);
  });
});
