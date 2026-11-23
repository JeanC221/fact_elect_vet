import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Pool } from "pg";
import { createEmissionSchema } from "@/test/pgRouteHarness";
import { TEST_JWT_SECRET, ADMIN_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

/**
 * Plan PC · PC4 (H-2) — `PUT /api/emission-mode` against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run emission-mode/route.pg`); skipped
 * otherwise. The write is "compare the mode the admin saw, then write" under
 * `SELECT … FOR UPDATE`: two tabs sending the same `expectedMode` cannot both
 * win, and the row's `updated_at` is the server's clock, never the body's.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tpc4_emission_mode";
const pool = url ? new Pool({ connectionString: url, max: 6, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));
vi.mock("@/services/auditLog", () => ({ writeAuditEvent: vi.fn(async () => {}) }));

const { PUT, GET } = await import("./route");

const CONFIGURED = { partnerId: true, username: true, accessKey: true };
const CLIENT_CLOCK = "2001-01-01T00:00:00.000Z";

let cookie: string;
const put = (mode: string, expectedMode: string | null) =>
  PUT(requestWithCookie("http://localhost/api/emission-mode", cookie, {
    method: "PUT", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode, configured: CONFIGURED, updatedAt: CLIENT_CLOCK, expectedMode }),
  }));

type Row = { mode: string; updated_at: Date };
const stored = async (): Promise<Row | undefined> =>
  (await pool!.query<Row>("SELECT mode, updated_at FROM credentials_config WHERE id = 1")).rows[0];
const seed = (mode: string) =>
  pool!.query("INSERT INTO credentials_config (id, mode, configured, updated_at) VALUES (1, $1, '{}', '2026-11-01T00:00:00Z')", [mode]);

/** Waits until `count` backends of this schema's pool sit on a row lock (the FOR UPDATE of the PUT). */
async function untilWaitingOnLock(count: number): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    const { rows } = await pool!.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE wait_event_type = 'Lock' AND query ILIKE '%credentials_config%FOR UPDATE%'`,
    );
    if (rows[0].n >= count) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`no llegaron ${count} PUT a esperar el bloqueo`);
}

describe.skipIf(!url)("PUT /api/emission-mode on a real Postgres (Plan PC · PC4)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    cookie = await issueSessionCookie(ADMIN_SESSION);
    await createEmissionSchema(pool!, SCHEMA, []);
  });
  beforeEach(async () => {
    await pool!.query("DELETE FROM credentials_config");
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("no row + expectedMode null ⇒ 200, creates it with the server's clock (the body's updatedAt is ignored)", async () => {
    const before = Date.now();
    const res = await put("production", null);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ mode: "production", configured: CONFIGURED, previousMode: null });
    const row = await stored();
    expect(row?.mode).toBe("production");
    expect(row!.updated_at.toISOString()).not.toBe(CLIENT_CLOCK);
    expect(row!.updated_at.getTime()).toBeGreaterThanOrEqual(before - 5_000);
    expect(body.updatedAt).toBe(row!.updated_at.toISOString());
  });

  it("no row + expectedMode 'sandbox' ⇒ 409, nothing created", async () => {
    const res = await put("production", "sandbox");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "emission_mode_conflict" }, currentMode: null });
    expect(await stored()).toBeUndefined();
  });

  it("matching expectedMode ⇒ 200 with the mode it replaced", async () => {
    await seed("sandbox");
    const res = await put("production", "sandbox");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mode: "production", previousMode: "sandbox" });
    expect((await stored())?.mode).toBe("production");
  });

  it("stale expectedMode ⇒ 409 with the mode in force, and the row is intact", async () => {
    await seed("production");
    const before = await stored();
    const res = await put("sandbox", "sandbox");
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toMatchObject({ error: { code: "emission_mode_conflict" }, currentMode: "production" });
    expect(body.error.message).toContain("Producción");
    expect(await stored()).toEqual(before);
  });

  it("a row already there + expectedMode null ⇒ 409, the row is intact", async () => {
    await seed("sandbox");
    const before = await stored();
    expect((await put("production", null)).status).toBe(409);
    expect(await stored()).toEqual(before);
  });

  it("a stored mode outside the enum ⇒ 503 config_corrupt, the row is intact", async () => {
    await seed("nope");
    const before = await stored();
    const res = await put("production", "sandbox");
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("config_corrupt");
    expect(await stored()).toEqual(before);
  });

  it("two PUTs with the same expectedMode, held on the row lock together ⇒ one 200 and one 409", async () => {
    await seed("sandbox");
    const holder = await pool!.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT mode FROM credentials_config WHERE id = 1 FOR UPDATE");
      const a = put("production", "sandbox");
      const b = put("production", "sandbox");
      await untilWaitingOnLock(2);
      await holder.query("COMMIT");
      const statuses = (await Promise.all([a, b])).map((r) => r.status).sort();
      expect(statuses).toEqual([200, 409]);
    } finally {
      holder.release();
    }
    expect((await stored())?.mode).toBe("production");
  });

  it.each([0, 1, 2])("five simultaneous PUTs from a stale screen (round %i) ⇒ exactly one 200", async () => {
    await seed("sandbox");
    const statuses = (await Promise.all(Array.from({ length: 5 }, () => put("production", "sandbox")))).map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(4);
  });

  it("two simultaneous first saves on an empty table ⇒ exactly one 200", async () => {
    const statuses = (await Promise.all([put("production", null), put("sandbox", null)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 409]);
    const { rows } = await pool!.query("SELECT id FROM credentials_config");
    expect(rows).toEqual([{ id: 1 }]);
  });

  it("the GET reads back what the PUT stored", async () => {
    await seed("sandbox");
    const saved = await (await put("production", "sandbox")).json();
    const read = await (await GET(requestWithCookie("http://localhost/api/emission-mode", cookie))).json();
    expect(read).toEqual({ mode: "production", configured: CONFIGURED, updatedAt: saved.updatedAt, customerIdOnly: false });
  });
});
