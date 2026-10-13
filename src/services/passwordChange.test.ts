import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * T8 (8.8, §13.2-E) — `changeStaffPassword`, through the REAL `staff_users`
 * store (60 s cache) over a fake table. Acceptance of 8.8: after the change,
 * this session goes on with the new `sv` and `mcp = false`, and every other
 * session of the person stops verifying. scrypt is replaced by spies (own file:
 * `vi.mock` is file-scoped): the derivations are counted, not timed.
 */

const { verifyPasswordSpy, hashPasswordSpy, table } = vi.hoisted(() => ({
  verifyPasswordSpy: vi.fn(async (password: string, _stored: string) => password === "temporal-de-jean-1234"),
  hashPasswordSpy: vi.fn(async (_password: string) => ""),
  table: {
    row: null as Record<string, unknown> | null,
    fail: null as Error | null,
    failWrites: null as Error | null,
    reads: 0,
    writes: [] as unknown[][],
  },
}));

vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: async ({ text, values }: { text: string; values: unknown[] }) => {
      if (table.fail) throw table.fail;
      if (text.startsWith("SELECT")) {
        table.reads += 1;
        const rows = table.row && table.row.id === values[0] ? [{ ...table.row }] : [];
        return { rows, rowCount: rows.length };
      }
      if (table.failWrites) throw table.failWrites;
      table.writes.push(values);
      const [id, newHash, expectedHash, expectedEpoch] = values;
      const r = table.row;
      if (!r || r.id !== id || r.password_hash !== expectedHash || r.active !== true || r.session_epoch !== expectedEpoch) {
        return { rows: [], rowCount: 0 };
      }
      table.row = { ...r, password_hash: newHash, must_change_password: false, password_changed_at: new Date() };
      return { rows: [], rowCount: 1 };
    },
  }),
}));

vi.mock("@/services/passwordHash", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/passwordHash")>();
  return { ...actual, verifyPassword: verifyPasswordSpy, hashPassword: hashPasswordSpy };
});

const { AuthError, changeStaffPassword, verifySession } = await import("@/services/auth");
const { CHANGE_STAFF_PASSWORD_SQL, clearStaffUserCache } = await import("@/services/staffUserStore");
const { signLegacySessionToken } = await import("@/services/sessionToken");
const { STAFF_HASH, STAFF_ID, STAFF_NEW_HASH, staffRow, staffSessionToken } = await import("@/test/staffSession");

const CURRENT = "temporal-de-jean-1234";
const NEW = "una frase larga que solo yo sé";

beforeEach(() => {
  verifyPasswordSpy.mockClear();
  hashPasswordSpy.mockReset();
  hashPasswordSpy.mockResolvedValue(STAFF_NEW_HASH);
  table.row = staffRow({ must_change_password: true });
  table.fail = null;
  table.failWrites = null;
  table.reads = 0;
  table.writes = [];
  clearStaffUserCache();
  process.env.JWT_SECRET = "test-secret-key-0123456789";
  process.env.EMPLOYEE_PASSWORD_HASH = "employee-hash";
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const key of ["JWT_SECRET", "EMPLOYEE_PASSWORD_HASH"]) delete process.env[key];
});

/** The session `verifySession` accepted for the current row. */
async function session(extra: Record<string, unknown> = { must_change_password: true }) {
  const payload = await verifySession(await staffSessionToken(extra));
  if (!payload) throw new Error("fixture session did not verify");
  return payload;
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
    return "ok";
  } catch (err) {
    if (err instanceof AuthError) return err.code;
    throw err;
  }
}

describe("changeStaffPassword — success", () => {
  it("stores the new hash conditionally and returns a token with mcp = false that verifies", async () => {
    const result = await changeStaffPassword(await session(), CURRENT, NEW);
    expect(result).toMatchObject({ admin: false, userId: STAFF_ID });
    expect(table.writes).toEqual([[STAFF_ID, STAFF_NEW_HASH, STAFF_HASH, 0]]);
    expect(hashPasswordSpy).toHaveBeenCalledWith(NEW);
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
    expect(verifyPasswordSpy).toHaveBeenCalledWith(CURRENT, STAFF_HASH);

    const next = await verifySession(result.token);
    expect(next).toMatchObject({ sub: STAFF_ID, mcp: false });
  });

  it("every OTHER session of the person dies at once on this instance (old sv, old mcp)", async () => {
    const otherDevice = await staffSessionToken({ must_change_password: true });
    const result = await changeStaffPassword(await session(), CURRENT, NEW);
    expect(await verifySession(otherDevice)).toBeNull();
    expect(await verifySession(result.token)).not.toBeNull();
  });

  it("a voluntary change (mcp already false) works the same", async () => {
    table.row = staffRow();
    const result = await changeStaffPassword(await session({}), CURRENT, NEW);
    expect(await verifySession(result.token)).toMatchObject({ mcp: false });
  });

  it("reads the row fresh, not from the 60 s cache: a reset meanwhile is not overwritten", async () => {
    const s = await session(); // caches the row with STAFF_HASH
    table.row = staffRow({ password_hash: "scrypt.131072.8.1.cmVzZXQ.cmVzZXQ", must_change_password: true });
    // From the cache the old temporary password would verify and overwrite the reset.
    expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("session_changed");
    expect(verifyPasswordSpy).not.toHaveBeenCalled();
    expect(table.writes).toEqual([]);
  });

  it("an update that loses the race (reset or deactivation in between) ⇒ session_changed", async () => {
    const s = await session();
    hashPasswordSpy.mockImplementationOnce(async () => {
      table.row = { ...table.row, password_hash: "scrypt.131072.8.1.cmVzZXQ.cmVzZXQ" };
      return STAFF_NEW_HASH;
    });
    expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("session_changed");
  });

  it("8.16: «cerrar sesiones» during the derivations wins ⇒ session_changed, password unchanged", async () => {
    const s = await session();
    hashPasswordSpy.mockImplementationOnce(async () => {
      table.row = { ...table.row, session_epoch: 1 };
      return STAFF_NEW_HASH;
    });
    expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("session_changed");
    expect(table.row?.password_hash).toBe(STAFF_HASH);
  });

  it("CHANGE_STAFF_PASSWORD_SQL is the statement used", () => {
    expect(CHANGE_STAFF_PASSWORD_SQL).toMatch(/AND password_hash = \$3 AND active AND session_epoch = \$4/);
  });
});

describe("changeStaffPassword — refusals", () => {
  it("wrong current password ⇒ invalid_current_password after ONE derivation, nothing hashed or written", async () => {
    expect(await codeOf(changeStaffPassword(await session(), "otra-cosa-equivocada", NEW))).toBe("invalid_current_password");
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
    expect(hashPasswordSpy).not.toHaveBeenCalled();
    expect(table.writes).toEqual([]);
  });

  it("new password = the email (any case) ⇒ password_equals_email, before any derivation", async () => {
    expect(await codeOf(changeStaffPassword(await session(), CURRENT, "  ANA@clinica.co "))).toBe("password_equals_email");
    expect(verifyPasswordSpy).not.toHaveBeenCalled();
  });

  it("deactivated, gone or with another role ⇒ session_changed, before any derivation", async () => {
    for (const row of [staffRow({ active: false, must_change_password: true }), null, staffRow({ role: "admin", must_change_password: true })]) {
      const s = await (async () => {
        table.row = staffRow({ must_change_password: true });
        clearStaffUserCache();
        return session();
      })();
      table.row = row;
      expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("session_changed");
    }
    expect(verifyPasswordSpy).not.toHaveBeenCalled();
  });

  it("a session revoked meanwhile («cerrar sesiones»: epoch + 1) but still accepted from the cache ⇒ session_changed, no new token", async () => {
    const s = await session(); // the cached row still has epoch 0 for up to 60 s
    table.row = staffRow({ must_change_password: true, session_epoch: 1 });
    expect(await verifySession(await staffSessionToken({ must_change_password: true }))).not.toBeNull(); // the cache still lets it in…
    expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("session_changed"); // …the change does not
    expect(verifyPasswordSpy).not.toHaveBeenCalled();
    expect(table.writes).toEqual([]);
  });

  it("mcp of the session ≠ the fresh row ⇒ session_changed", async () => {
    const s = await session();
    table.row = staffRow({ must_change_password: false });
    expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("session_changed");
  });

  it("a shared-login session ⇒ shared_login, no database", async () => {
    const legacy = await verifySession((await signLegacySessionToken("employee", "recepcion@clinica.co")) as string);
    expect(legacy).not.toBeNull();
    table.reads = 0;
    expect(await codeOf(changeStaffPassword(legacy!, CURRENT, NEW))).toBe("shared_login");
    expect(table.reads).toBe(0);
  });

  it("staff_users unreadable ⇒ store_unavailable, no derivation", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = await session();
    table.fail = new Error("connect ECONNREFUSED");
    expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("store_unavailable");
    expect(verifyPasswordSpy).not.toHaveBeenCalled();
  });

  it("the write fails ⇒ store_unavailable (never a token for an unknown state)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const s = await session();
    table.failWrites = new Error("Query read timeout");
    expect(await codeOf(changeStaffPassword(s, CURRENT, NEW))).toBe("store_unavailable");
  });
});
