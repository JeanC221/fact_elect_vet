import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";

/**
 * Task 8.5 (`docs/AUDIT_REPORT.md` §13.2-D) — the store against a SIMULATED
 * SQL contract: an in-memory `login_rate_limits` whose row locks behave like
 * Postgres' (`FOR UPDATE` / `ON CONFLICT DO UPDATE` wait for the holder until
 * COMMIT; `SKIP LOCKED` skips held rows). Every statement yields first, so
 * concurrent logins really interleave.
 */

interface Row {
  kind: string;
  attempts: unknown;
  locked_until: string | null; // pg returns bigint as a string
  updated_at: number;
}

const db = vi.hoisted(() => ({
  rows: new Map<string, Row>(),
  holders: new Map<string, number>(),
  waiters: [] as Array<() => void>,
  clock: { now: 0 },
  failOn: null as RegExp | null,
  failCode: "42P01",
  connectError: null as Error | null,
  statements: [] as string[],
  nextTx: 1,
  released: [] as Array<boolean | undefined>,
}));

vi.mock("@/services/db", () => ({
  getPool: () => ({
    connect: async () => {
      if (db.connectError) throw db.connectError;
      const tx = db.nextTx++;
      const held = new Set<string>();
      const lock = async (hash: string) => {
        while (db.holders.has(hash) && db.holders.get(hash) !== tx) {
          await new Promise<void>((resolve) => db.waiters.push(resolve));
        }
        db.holders.set(hash, tx);
        held.add(hash);
      };
      const unlockAll = () => {
        for (const hash of held) db.holders.delete(hash);
        held.clear();
        for (const wake of db.waiters.splice(0)) wake();
      };
      return {
        release: (destroy?: boolean) => db.released.push(destroy),
        query: async (sql: string, params: unknown[] = []) => {
          await new Promise((r) => setImmediate(r));
          db.statements.push(sql);
          if (db.failOn?.test(sql)) throw Object.assign(new Error("boom detail email_hash=secret"), { code: db.failCode });
          if (sql === "COMMIT" || sql === "ROLLBACK") {
            unlockAll();
            return { rows: [] };
          }
          if (sql === "BEGIN" || sql.startsWith("SET LOCAL")) return { rows: [] };
          if (sql === LOCK_RATE_LIMIT_ROW_SQL) {
            const [hash, kind] = params as [string, string];
            await lock(hash);
            const row = db.rows.get(hash) ?? { kind, attempts: [], locked_until: null, updated_at: 0 };
            row.updated_at = db.clock.now; // the BEFORE UPDATE trigger, or the INSERT default
            db.rows.set(hash, row);
            return { rows: [row] };
          }
          if (sql === READ_RATE_LIMIT_ROW_SQL) {
            const [hash] = params as [string];
            await lock(hash);
            const row = db.rows.get(hash);
            return { rows: row ? [row] : [] };
          }
          if (sql === WRITE_RATE_LIMIT_ROW_SQL) {
            const [hash, attempts, lockedUntil] = params as [string, string, number | null];
            if (db.holders.get(hash) !== tx) throw new Error("write without the row lock");
            const row = db.rows.get(hash)!;
            row.attempts = JSON.parse(attempts);
            row.locked_until = lockedUntil === null ? null : String(lockedUntil);
            row.updated_at = db.clock.now;
            return { rows: [] };
          }
          if (sql === PURGE_RATE_LIMIT_ROWS_SQL) {
            const [nowMs, own] = params as [number, string[]];
            let deleted = 0;
            for (const [hash, row] of [...db.rows].sort((a, b) => a[1].updated_at - b[1].updated_at)) {
              if (deleted >= 100) break;
              if (row.updated_at >= db.clock.now - 3_600_000) continue;
              if (row.locked_until !== null && Number(row.locked_until) > nowMs) continue;
              if (own.includes(hash)) continue;
              if (db.holders.has(hash) && db.holders.get(hash) !== tx) continue; // SKIP LOCKED
              db.rows.delete(hash);
              deleted++;
            }
            return { rows: [] };
          }
          throw new Error(`unexpected SQL: ${sql}`);
        },
      };
    },
  }),
}));

import {
  LOCK_RATE_LIMIT_ROW_SQL,
  PURGE_RATE_LIMIT_ROWS_SQL,
  READ_RATE_LIMIT_ROW_SQL,
  WRITE_RATE_LIMIT_ROW_SQL,
  RATE_LIMIT_BUSY_RETRY_SECONDS,
  releaseLoginAttempt,
  reserveLoginAttempt,
} from "./loginRateLimitStore";
import { hmacBase64Url } from "./jwt";

const T0 = 1_700_000_000_000;
const EMAIL = "Ana@Clinica.co";
const IP = "203.0.113.9";

beforeEach(() => {
  process.env.JWT_SECRET = "test-secret-key-0123456789";
  db.rows.clear();
  db.holders.clear();
  db.waiters.length = 0;
  db.clock.now = T0;
  db.failOn = null;
  db.failCode = "42P01";
  db.connectError = null;
  db.statements.length = 0;
  db.released.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  delete process.env.JWT_SECRET;
  vi.restoreAllMocks();
});

/** One login as the page runs it: reserve, then (if allowed) the password check. */
async function login(email: string, ip: string | null, passwordOk: boolean, checks: { n: number }) {
  const attempt = await reserveLoginAttempt(email, ip, db.clock.now);
  if (!attempt.allowed) return "blocked";
  checks.n++; // scrypt would run here
  if (passwordOk) await releaseLoginAttempt(attempt.reservation, "success");
  return passwordOk ? "ok" : "failed";
}

const rowOf = async (kind: "email" | "ip", value: string) => db.rows.get(await hmacBase64Url(`rl:${kind}:${value}`));

describe("reserveLoginAttempt — atomic (B2)", () => {
  it("10 concurrent attempts at one email ⇒ exactly 5 reach the password check", async () => {
    const checks = { n: 0 };
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => login(EMAIL, IP, false, checks)));
    expect(checks.n).toBe(5);
    expect(outcomes.filter((o) => o === "blocked")).toHaveLength(5);
    expect(db.holders.size).toBe(0); // every lock released
  });

  it("40 concurrent attempts from one IP, each at its own email ⇒ exactly 30", async () => {
    const checks = { n: 0 };
    await Promise.all(Array.from({ length: 40 }, (_, i) => login(`u${i}@x.co`, IP, false, checks)));
    expect(checks.n).toBe(30);
  });

  it("an email locked out does not block another email from the same IP", async () => {
    const checks = { n: 0 };
    for (let i = 0; i < 6; i++) await login(EMAIL, IP, false, checks);
    expect(await login(EMAIL, IP, true, checks)).toBe("blocked");
    expect(await login("otra@clinica.co", IP, true, checks)).toBe("ok");
  });

  it("no IP ⇒ only the email limit (no IP row)", async () => {
    const checks = { n: 0 };
    for (let i = 0; i < 40; i++) await login(`u${i}@x.co`, null, false, checks);
    expect(checks.n).toBe(40);
    expect([...db.rows.values()].every((r) => r.kind === "email")).toBe(true);
    expect(await login(EMAIL, null, false, checks)).toBe("failed");
  });

  it("the email is normalized: «Ana@Clinica.co» and « ana@clinica.co » share a row", async () => {
    await reserveLoginAttempt(EMAIL, null, T0);
    await reserveLoginAttempt(" ana@clinica.co ", null, T0 + 1);
    expect((await rowOf("email", "ana@clinica.co"))?.attempts).toEqual([T0, T0 + 1]);
  });

  it("purges, then locks IP before email (fixed order, no deadlock, short hold)", async () => {
    await reserveLoginAttempt(EMAIL, IP, T0);
    const locks = db.statements.filter((s) => s === LOCK_RATE_LIMIT_ROW_SQL);
    expect(locks).toHaveLength(2);
    expect(db.statements.indexOf(PURGE_RATE_LIMIT_ROWS_SQL)).toBeLessThan(db.statements.indexOf(LOCK_RATE_LIMIT_ROW_SQL));
    expect([...db.rows.values()].map((r) => r.kind)).toEqual(["ip", "email"]);
  });

  it("keys are HMAC(JWT_SECRET, «rl:<kind>:» + value) — never the raw value nor a bare SHA-256", async () => {
    await reserveLoginAttempt(EMAIL, IP, T0);
    const keys = [...db.rows.keys()];
    expect(keys).toEqual([await hmacBase64Url(`rl:ip:${IP}`), await hmacBase64Url("rl:email:ana@clinica.co")]);
    const forbidden = [IP, "ana@clinica.co", createHash("sha256").update(IP).digest("hex"), createHash("sha256").update("ana@clinica.co").digest("hex")];
    for (const k of keys) expect(forbidden).not.toContain(k);
  });
});

describe("releaseLoginAttempt", () => {
  it("success: the email row is cleared, only this attempt leaves the IP row", async () => {
    await reserveLoginAttempt("otra@x.co", IP, T0); // someone else's failure from the same IP
    for (let i = 1; i <= 3; i++) await reserveLoginAttempt(EMAIL, IP, T0 + i);
    const ok = await reserveLoginAttempt(EMAIL, IP, T0 + 10);
    expect(ok.allowed).toBe(true);
    if (!ok.allowed) return;
    await releaseLoginAttempt(ok.reservation, "success");
    expect((await rowOf("email", "ana@clinica.co"))?.attempts).toEqual([]);
    expect((await rowOf("ip", IP))?.attempts).toEqual([T0, T0 + 1, T0 + 2, T0 + 3]);
  });

  it("success on the attempt that started the email lockout lifts it", async () => {
    for (let i = 0; i < 4; i++) await reserveLoginAttempt(EMAIL, null, T0 + i);
    const fifth = await reserveLoginAttempt(EMAIL, null, T0 + 4);
    if (!fifth.allowed) throw new Error("the 5th attempt must go through");
    expect((await rowOf("email", "ana@clinica.co"))?.locked_until).not.toBeNull();
    await releaseLoginAttempt(fifth.reservation, "success");
    expect((await reserveLoginAttempt(EMAIL, null, T0 + 5)).allowed).toBe(true);
  });

  it("not_checked: this attempt leaves every row", async () => {
    await reserveLoginAttempt(EMAIL, IP, T0);
    const r = await reserveLoginAttempt(EMAIL, IP, T0 + 1);
    if (!r.allowed) return;
    await releaseLoginAttempt(r.reservation, "not_checked");
    expect((await rowOf("email", "ana@clinica.co"))?.attempts).toEqual([T0]);
    expect((await rowOf("ip", IP))?.attempts).toEqual([T0]);
  });

  it("null reservation (storage was down) → no query", async () => {
    await releaseLoginAttempt(null, "success");
    expect(db.statements).toHaveLength(0);
  });
});

describe("purge (B3)", () => {
  it("deletes rows idle > 1 h and not locked out; keeps fresh, locked and own rows", async () => {
    const put = (hash: string, row: Partial<Row>) => db.rows.set(hash, { kind: "email", attempts: [], locked_until: null, updated_at: T0, ...row });
    const old = T0 - 3_600_001;
    put("stale", { updated_at: old });
    put("fresh", { updated_at: T0 - 3_599_000 });
    put("locked", { updated_at: old, locked_until: String(T0 + 60_000) });
    put("expired-lock", { updated_at: old, locked_until: String(T0 - 1) });
    await reserveLoginAttempt(EMAIL, null, T0);
    expect([...db.rows.keys()].sort()).toEqual([await hmacBase64Url("rl:email:ana@clinica.co"), "fresh", "locked"].sort());
  });

  it("at most 100 rows per login, oldest first", async () => {
    for (let i = 0; i < 150; i++) db.rows.set(`old${i}`, { kind: "ip", attempts: [], locked_until: null, updated_at: T0 - 7_200_000 + i });
    await reserveLoginAttempt(EMAIL, null, T0);
    expect(db.rows.size).toBe(51);
    expect(db.rows.has("old99")).toBe(false);
    expect(db.rows.has("old100")).toBe(true);
  });

  it("skips a stale row another login holds (SKIP LOCKED)", async () => {
    db.rows.set("held", { kind: "ip", attempts: [], locked_until: null, updated_at: T0 - 7_200_000 });
    db.holders.set("held", 999);
    await reserveLoginAttempt(EMAIL, null, T0);
    expect(db.rows.has("held")).toBe(true);
  });

  it("the SQL keeps the contract: idle 1 h, not locked out, not own keys, 100, SKIP LOCKED", () => {
    const sql = PURGE_RATE_LIMIT_ROWS_SQL.replace(/\s+/g, " ");
    expect(sql).toContain("updated_at < now() - interval '1 hour'");
    expect(sql).toContain("(locked_until IS NULL OR locked_until <= $1)");
    expect(sql).toContain("email_hash <> ALL($2::text[])");
    expect(sql).toContain("ORDER BY updated_at LIMIT 100 FOR UPDATE SKIP LOCKED");
  });
});

describe("fail-open / fail-closed", () => {
  const exact = (sql: string) => new RegExp(`^${sql.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);
  const logged = () => JSON.stringify((console.error as unknown as { mock: { calls: unknown[] } }).mock.calls);

  it.each([LOCK_RATE_LIMIT_ROW_SQL, PURGE_RATE_LIMIT_ROWS_SQL, WRITE_RATE_LIMIT_ROW_SQL, "COMMIT"])(
    "an immediate failure → allowed without reservation, rolled back, nothing leaked to the log",
    async (failing) => {
      db.failOn = exact(failing);
      db.failCode = "42P01";
      const result = await reserveLoginAttempt(EMAIL, IP, T0);
      expect(result).toEqual({ allowed: true, reservation: null });
      expect(db.holders.size).toBe(0);
      expect(logged()).toContain("42P01");
      expect(logged()).toContain("failing open");
      expect(logged()).not.toContain("secret");
    },
  );

  it.each([["lock_timeout", "55P03"], ["statement_timeout", "57014"]])(
    "%s (an attacker flooding one key) → blocked for a minute, nothing counted",
    async (_label, code) => {
      db.failOn = exact(LOCK_RATE_LIMIT_ROW_SQL);
      db.failCode = code;
      expect(await reserveLoginAttempt(EMAIL, IP, T0)).toEqual({ allowed: false, retryAfterSeconds: RATE_LIMIT_BUSY_RETRY_SECONDS });
      expect(db.holders.size).toBe(0);
      expect(logged()).toContain("failing closed");
    },
  );

  it("waiting too long for a pooled client → blocked for a minute", async () => {
    db.connectError = new Error("timeout exceeded when trying to connect");
    expect(await reserveLoginAttempt(EMAIL, IP, T0)).toEqual({ allowed: false, retryAfterSeconds: 60 });
    db.connectError = new Error("connect ECONNREFUSED 127.0.0.1:6543");
    expect(await reserveLoginAttempt(EMAIL, IP, T0)).toEqual({ allowed: true, reservation: null });
  });

  it.each(["Connection terminated due to connection timeout", "Query read timeout"])(
    "8.16: pg's own timeout %j → blocked for a minute (fail closed, not open)",
    async (message) => {
      db.connectError = new Error(message);
      expect(await reserveLoginAttempt(EMAIL, IP, T0)).toEqual({ allowed: false, retryAfterSeconds: 60 });
      expect(logged()).toContain("failing closed");
    },
  );

  it("no JWT_SECRET → allowed without reservation, no query", async () => {
    delete process.env.JWT_SECRET;
    expect(await reserveLoginAttempt(EMAIL, IP, T0)).toEqual({ allowed: true, reservation: null });
    expect(db.statements).toHaveLength(0);
  });

  it("a failing release never throws", async () => {
    const r = await reserveLoginAttempt(EMAIL, IP, T0);
    if (!r.allowed) return;
    db.failOn = /^UPDATE/;
    await expect(releaseLoginAttempt(r.reservation, "success")).resolves.toBeUndefined();
    expect(db.holders.size).toBe(0);
  });

  it("a corrupt row counts as empty and is overwritten", async () => {
    const hash = await hmacBase64Url("rl:email:ana@clinica.co");
    db.rows.set(hash, { kind: "email", attempts: "garbage", locked_until: null, updated_at: T0 });
    expect((await reserveLoginAttempt(EMAIL, null, T0)).allowed).toBe(true);
    expect(db.rows.get(hash)?.attempts).toEqual([T0]);
  });

  it("the transaction bounds every statement and every lock wait", async () => {
    await reserveLoginAttempt(EMAIL, null, T0);
    expect(db.statements.slice(0, 2)).toEqual(["BEGIN", "SET LOCAL statement_timeout = 2000; SET LOCAL lock_timeout = 2000"]);
  });
});
