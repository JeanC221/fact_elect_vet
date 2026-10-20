import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";

/**
 * F.1 — `billingStartStore` against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run billingStartStore.pg`); skipped
 * otherwise. Runs the REAL `docs/SQL_F_fecha_corte.sql` (its transaction, with
 * `public.` pointed at a throwaway schema), so the single-row table, its seed
 * and the store are proven together.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tf1_billing_start";
const pool = url ? new Pool({ connectionString: url, max: 10, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const { readBillingStart, writeBillingStart, BillingStartStoreError } = await import("./billingStartStore");

const JEAN = "00000000-0000-4000-8000-00000000000b";
const ANDREA = "00000000-0000-4000-8000-00000000000a";

const sql = readFileSync(path.resolve(process.cwd(), "docs/SQL_F_fecha_corte.sql"), "utf8");
const transaction = sql.slice(sql.search(/^BEGIN;$/m), sql.search(/^COMMIT;$/m) + "COMMIT;".length).replaceAll("public.", `${SCHEMA}.`);
const applyScript = () => pool!.query(transaction);

/** A save from a screen that shows the value stored right now. */
async function save(at: string, staffUserId: string) {
  const shown = (await readBillingStart()).billingStartAt;
  return writeBillingStart({ at: new Date(at), expected: shown === null ? null : new Date(shown), staffUserId });
}

async function rejection(p: Promise<unknown>): Promise<unknown> {
  return p.then(() => { throw new Error("se esperaba un rechazo"); }, (err: unknown) => err);
}

describe.skipIf(!url)("app_settings / billing cutoff on Postgres (F.1)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    // Supabase's API roles, so the script's REVOKE runs as in production.
    await pool!.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
    END $$`);
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool!.query(`CREATE TABLE ${SCHEMA}.staff_users (id uuid PRIMARY KEY, display_name text NOT NULL)`);
    await pool!.query(`INSERT INTO ${SCHEMA}.staff_users VALUES ($1, 'Jean'), ($2, 'Andrea')`, [JEAN, ANDREA]);
    await applyScript();
  });

  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("the script seeds exactly one row with no cutoff", async () => {
    expect(await readBillingStart()).toEqual({ billingStartAt: null, updatedAt: expect.any(String), updatedByName: null });
    const { rows } = await pool!.query("SELECT id FROM app_settings");
    expect(rows).toEqual([{ id: 1 }]);
  });

  it("a second row is impossible (CHECK id = 1 and the primary key)", async () => {
    await expect(pool!.query("INSERT INTO app_settings (id) VALUES (2)")).rejects.toMatchObject({ code: "23514" });
    await expect(pool!.query("INSERT INTO app_settings (id) VALUES (1)")).rejects.toMatchObject({ code: "23505" });
  });

  it("RLS is on and the API roles have no privilege", async () => {
    const rls = await pool!.query(`SELECT relrowsecurity FROM pg_class WHERE oid = '${SCHEMA}.app_settings'::regclass`);
    expect(rls.rows).toEqual([{ relrowsecurity: true }]);
    const grants = await pool!.query(
      `SELECT grantee FROM information_schema.role_table_grants
       WHERE table_schema = $1 AND table_name = 'app_settings' AND grantee IN ('anon', 'authenticated')`,
      [SCHEMA],
    );
    expect(grants.rows).toEqual([]);
  });

  it("write → read round trip, with the previous value and the author's name", async () => {
    const first = await save("2026-10-21T13:00:00Z", JEAN);
    expect(first).toEqual({
      billingStartAt: "2026-10-21T13:00:00.000Z", previousBillingStartAt: null, updatedAt: expect.any(String), updatedByName: "Jean",
    });
    const second = await save("2026-10-21T14:30:00Z", ANDREA);
    expect(second).toMatchObject({ billingStartAt: "2026-10-21T14:30:00.000Z", previousBillingStartAt: "2026-10-21T13:00:00.000Z", updatedByName: "Andrea" });
    expect(await readBillingStart()).toMatchObject({ billingStartAt: "2026-10-21T14:30:00.000Z", updatedByName: "Andrea" });
  });

  it("re-running the script keeps the saved cutoff (idempotent, no reset to NULL)", async () => {
    const before = await readBillingStart();
    await applyScript();
    expect(await readBillingStart()).toEqual(before);
  });

  it("concurrent saves from the same screen: exactly one wins, the others get conflict with the winner's value", async () => {
    const shown = (await readBillingStart()).billingStartAt;
    const expected = shown === null ? null : new Date(shown);
    const values = Array.from({ length: 8 }, (_, i) => new Date(Date.UTC(2026, 9, 22, 13, i)));
    // Hold the row so the 8 saves all start before any of them reads it.
    const holder = await pool!.connect();
    await holder.query("BEGIN; SELECT 1 FROM app_settings WHERE id = 1 FOR UPDATE");
    const pending = Promise.allSettled(values.map((at, i) => writeBillingStart({ at, expected, staffUserId: i % 2 ? JEAN : ANDREA })));
    for (let waiting = 0; waiting < values.length; ) {
      await new Promise((r) => setTimeout(r, 20));
      const { rows } = await pool!.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()",
      );
      waiting = rows[0].n;
    }
    await holder.query("ROLLBACK");
    holder.release();
    const results = await pending;
    const won = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const lost = results.flatMap((r) => (r.status === "rejected" ? [r.reason as InstanceType<typeof BillingStartStoreError>] : []));
    expect(won).toHaveLength(1);
    expect(won[0].previousBillingStartAt).toBe(shown);
    expect(lost.map((e) => [e.code, e.current])).toEqual(Array(7).fill(["conflict", won[0].billingStartAt]));
    expect((await readBillingStart()).billingStartAt).toBe(won[0].billingStartAt);
  });

  it("a stale screen (it saw no cutoff, there is one now) is refused and changes nothing", async () => {
    const before = await readBillingStart();
    const err = await rejection(writeBillingStart({ at: new Date("2026-10-25T13:00:00Z"), expected: null, staffUserId: JEAN }));
    expect(err).toMatchObject({ code: "conflict", current: before.billingStartAt });
    expect(await readBillingStart()).toEqual(before);
  });

  it("deleting the author leaves the cutoff, without a name", async () => {
    await pool!.query("INSERT INTO staff_users VALUES ('00000000-0000-4000-8000-0000000000ff', 'Temporal')");
    await save("2026-10-23T13:00:00Z", "00000000-0000-4000-8000-0000000000ff");
    await pool!.query("DELETE FROM staff_users WHERE id = '00000000-0000-4000-8000-0000000000ff'");
    expect(await readBillingStart()).toMatchObject({ billingStartAt: "2026-10-23T13:00:00.000Z", updatedByName: null });
  });

  it("an unknown author fails before the COMMIT: query_failed, rolled back, nothing changed", async () => {
    const before = await readBillingStart();
    const err = await rejection(save("2026-10-24T13:00:00Z", "00000000-0000-4000-8000-0000000000ee"));
    expect(err).toBeInstanceOf(BillingStartStoreError);
    expect((err as InstanceType<typeof BillingStartStoreError>).code).toBe("query_failed");
    expect(await readBillingStart()).toEqual(before);
  });

  it("without the row, read and write fail closed with row_missing (the write inserts nothing)", async () => {
    await pool!.query("DELETE FROM app_settings");
    for (const op of [readBillingStart(), writeBillingStart({ at: new Date("2026-10-24T13:00:00Z"), expected: null, staffUserId: JEAN })]) {
      const err = await rejection(op);
      expect((err as InstanceType<typeof BillingStartStoreError>).code).toBe("row_missing");
    }
    expect((await pool!.query("SELECT count(*)::int AS n FROM app_settings")).rows).toEqual([{ n: 0 }]);
  });
});
