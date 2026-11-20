import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { billingStartScript, ensureSupabaseRoles, queueDismissalsScript } from "@/test/pgRouteHarness";

/**
 * M.6a — `QUEUE_STATE_SQL` against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run queueStateStore.pg`); skipped
 * otherwise. Creates and drops its own tables in a throwaway schema, with the
 * production columns the cross reads (SQL_T5_cola.sql, SQL_T6_reconciliacion.sql,
 * SQL_T8_identidad.sql, SQL_T11_estado_dian.sql) and, since F.2b, the REAL
 * `docs/sql/SQL_F_fecha_corte.sql` (the cutoff is read in the same statement).
 *
 * Pins `attempt_name` (who started the claim's attempt, its own join, never the
 * lock holder's) and what another workstation's light poll sees while the REAL
 * `acquireInvoiceClaim` races: the claim's state with the winner's name or no
 * claim yet — never a loser's name, never a third state. The last block runs
 * `GET /api/queue-state` end to end on the same database.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tm6a_queue_state";
const pool = url ? new Pool({ connectionString: url, max: 20, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const { readQueueState } = await import("./queueStateStore");
const { acquireInvoiceClaim, acquireAnnulmentClaim, markClaimEmitted } = await import("./invoiceClaims");
const { queueRowState } = await import("@/mappers/queueState");
const { acquireEditLock } = await import("./editLockStore");
const { createDeadline } = await import("./httpTimeout");

const ANDREA = "00000000-0000-4000-8000-00000000000a";
const JEAN = "00000000-0000-4000-8000-00000000000b";
const RECEPCION = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];
const NAMES: Record<string, string> = { [ANDREA]: "Andrea", [JEAN]: "Jean", [RECEPCION[0]]: "Recepción 1", [RECEPCION[1]]: "Recepción 2", [RECEPCION[2]]: "Recepción 3" };
const DEVICE_A = "a".repeat(32);
const billingScript = billingStartScript(SCHEMA);
const DEVICE_B = "b".repeat(32);

async function stateOf(id: string, device: string | null = DEVICE_B) {
  const snap = await readQueueState([id], device, createDeadline(10_000));
  return queueRowState({ ...snap.rows.get(id)!, now: snap.serverNow!, minAgeMinutes: 15 });
}

describe.skipIf(!url)("queue state cross on Postgres (M.6a)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool!.query(`
      CREATE TABLE ${SCHEMA}.staff_users (id uuid PRIMARY KEY, display_name text NOT NULL);
      CREATE TABLE ${SCHEMA}.invoice_claims (
        consultation_id text PRIMARY KEY,
        status text NOT NULL CHECK (status IN ('pending', 'emitted', 'unknown', 'annulling', 'annulled')),
        idempotency_key text, invoice_id text,
        claimed_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, last_error text,
        attempt_started_at timestamptz NOT NULL DEFAULT now(), reconcile_checked_at timestamptz,
        reconcile_absent_count smallint NOT NULL DEFAULT 0, reconcile_first_absent_at timestamptz,
        attempt_by uuid REFERENCES ${SCHEMA}.staff_users (id));
      CREATE TABLE ${SCHEMA}.credit_note_claims (
        provet_credit_note_id text PRIMARY KEY, original_consultation_id text NOT NULL,
        siigo_invoice_id text NOT NULL, status text NOT NULL DEFAULT 'pending', siigo_credit_note_id text,
        dian_reason smallint NOT NULL, idempotency_key text NOT NULL, amount_cents bigint NOT NULL,
        claimed_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, last_error text,
        attempt_by uuid REFERENCES ${SCHEMA}.staff_users (id));
      CREATE TABLE ${SCHEMA}.invoices (
        invoice_id text PRIMARY KEY, consultation_id text NOT NULL, status text NOT NULL, stamp_requested boolean,
        payment_mode text); -- P4/A2 T4: read by the credit-mode block of \`acquireAnnulmentClaim\`
      CREATE INDEX ON ${SCHEMA}.invoices (consultation_id);
      CREATE TABLE ${SCHEMA}.consultation_edit_locks (
        consultation_id text PRIMARY KEY,
        editing_by text NOT NULL CHECK (editing_by ~ '^[0-9a-f]{32}$'),
        editing_role text NOT NULL CHECK (editing_role IN ('admin', 'employee')),
        editing_since timestamptz NOT NULL DEFAULT now(),
        editing_until timestamptz NOT NULL,
        editing_user_id uuid REFERENCES ${SCHEMA}.staff_users (id) ON DELETE SET NULL,
        CHECK (editing_until > editing_since));`);
    await ensureSupabaseRoles(pool!);
    await pool!.query(billingScript);
    // Plan V · V3.2 — the cross joins `queue_dismissals` (the REAL V3.1 script, as in production).
    await pool!.query(queueDismissalsScript(SCHEMA));
    for (const [id, name] of Object.entries(NAMES)) {
      await pool!.query(`INSERT INTO ${SCHEMA}.staff_users (id, display_name) VALUES ($1, $2)`, [id, name]);
    }
    const clients = await Promise.all(Array.from({ length: 20 }, () => pool!.connect()));
    clients.forEach((c) => c.release());
  }, 60_000);
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("attempt_name is the attempt's person; NULL attempt_by ⇒ null; no claim ⇒ no claim", async () => {
    await pool!.query(
      `INSERT INTO invoice_claims (consultation_id, status, idempotency_key, attempt_by) VALUES ('n-1', 'pending', 'k1', $1), ('n-2', 'pending', 'k2', NULL)`,
      [ANDREA],
    );
    const snap = await readQueueState(["n-1", "n-2", "n-3"], DEVICE_B, createDeadline(10_000));
    expect(snap.rows.get("n-1")!.claim!.attemptName).toBe("Andrea");
    expect(snap.rows.get("n-2")!.claim!.attemptName).toBeNull();
    expect(snap.rows.get("n-3")!.claim).toBeNull();
    expect((await stateOf("n-1")).attemptName).toBe("Andrea");
    expect(await stateOf("n-2")).not.toHaveProperty("attemptName");
  });

  it("the claim's person and the lock's person are separate joins: neither leaks into the other", async () => {
    await pool!.query(`INSERT INTO invoice_claims (consultation_id, status, idempotency_key, attempt_by) VALUES ('j-1', 'pending', 'k', $1)`, [ANDREA]);
    await pool!.query(
      `INSERT INTO consultation_edit_locks (consultation_id, editing_by, editing_role, editing_until, editing_user_id)
       VALUES ('j-1', $1, 'admin', now() + interval '90 seconds', $2), ('j-2', $1, 'admin', now() + interval '90 seconds', $2)`,
      [DEVICE_A, JEAN],
    );
    const snap = await readQueueState(["j-1", "j-2"], DEVICE_B, createDeadline(10_000));
    expect(snap.rows.get("j-1")!.claim!.attemptName).toBe("Andrea");
    expect(snap.rows.get("j-1")!.lock!.name).toBe("Jean");
    expect(snap.rows.get("j-2")!.claim).toBeNull();
    expect(snap.rows.get("j-2")!.lock!.name).toBe("Jean");
    // The claim wins over the lock (§9.2-B): EN_PROCESO by Andrea, not EN_EDICION by Jean.
    const row = await stateOf("j-1");
    expect(row).toMatchObject({ state: "EN_PROCESO", reason: "emitting", attemptName: "Andrea" });
    expect(row.editing).toBeUndefined();
  });

  it("annulment: attempt_by is the annuller, so the row names who is annulling", async () => {
    await pool!.query(
      `INSERT INTO invoice_claims (consultation_id, status, idempotency_key, invoice_id, resolved_at, attempt_by)
       VALUES ('a-1', 'emitted', 'k', 'INV-a1', now(), $1)`,
      [ANDREA],
    );
    await pool!.query(`INSERT INTO invoices (invoice_id, consultation_id, status, payment_mode) VALUES ('INV-a1', 'a-1', 'Accepted', 'contado')`);
    expect(await stateOf("a-1")).toEqual({ state: "FACTURADO", reason: null, message: null, invoiceId: "INV-a1" });
    await acquireAnnulmentClaim("a-1", "INV-a1", JEAN);
    expect(await stateOf("a-1")).toMatchObject({ state: "EN_PROCESO", reason: "annulling", attemptName: "Jean" });
  });

  it("PC6: sameUser = the session's person, in the same SELECT; NULL person or NULL holder ⇒ false; the state never changes", async () => {
    await pool!.query(
      `INSERT INTO invoice_claims (consultation_id, status, idempotency_key, attempt_by)
       VALUES ('s-1', 'pending', 'k1', $1), ('s-2', 'pending', 'k2', $2), ('s-3', 'pending', 'k3', NULL)`,
      [ANDREA, JEAN],
    );
    await pool!.query(
      `INSERT INTO consultation_edit_locks (consultation_id, editing_by, editing_role, editing_until, editing_user_id)
       VALUES ('s-4', $1, 'employee', now() + interval '90 seconds', $2), ('s-5', $1, 'employee', now() + interval '90 seconds', NULL)`,
      [DEVICE_A, ANDREA],
    );
    const ids = ["s-1", "s-2", "s-3", "s-4", "s-5", "s-6"];
    const as = async (user: string | null) => (await readQueueState(ids, DEVICE_B, createDeadline(10_000), user)).rows;
    const andrea = await as(ANDREA);
    expect(ids.map((id) => andrea.get(id)!.claim?.attemptSameUser)).toEqual([true, false, false, undefined, undefined, undefined]);
    expect(ids.map((id) => andrea.get(id)!.lock?.sameUser)).toEqual([undefined, undefined, undefined, true, false, undefined]);
    const jean = await as(JEAN);
    expect(ids.map((id) => jean.get(id)!.claim?.attemptSameUser)).toEqual([false, true, false, undefined, undefined, undefined]);
    expect(jean.get("s-4")!.lock!.sameUser).toBe(false);
    const nobody = await as(null);
    expect(ids.flatMap((id) => [nobody.get(id)!.claim?.attemptSameUser, nobody.get(id)!.lock?.sameUser]).filter((v) => v === true)).toEqual([]);
    // The fiscal state is the same whoever asks.
    const stateFor = async (user: string | null) => {
      const snap = await readQueueState(ids, DEVICE_B, createDeadline(10_000), user);
      return ids.map((id) => { const { attemptSameUser: _a, editing: _e, ...rest } = queueRowState({ ...snap.rows.get(id)!, now: snap.serverNow!, minAgeMinutes: 15 }); return rest; });
    };
    expect(await stateFor(ANDREA)).toEqual(await stateFor(null));
    expect(await stateFor(JEAN)).toEqual(await stateFor(null));
  });

  it("PC6: a refused acquireEditLock says whether the holder is the same person (Andrea on two PCs, Jean, nobody)", async () => {
    const base = { consultationId: "e-1", role: "employee" as const, takeover: false };
    expect(await acquireEditLock({ ...base, deviceId: DEVICE_A, userId: ANDREA })).toMatchObject({ held: true });
    const refused = async (userId: string | null) => {
      const r = await acquireEditLock({ ...base, deviceId: DEVICE_B, userId });
      if (r.held) throw new Error("expected a refusal");
      return r.holder;
    };
    expect(await refused(ANDREA)).toMatchObject({ name: "Andrea", sameUser: true });
    expect(await refused(JEAN)).toMatchObject({ name: "Andrea", sameUser: false });
    expect(await refused(null)).toMatchObject({ sameUser: false });
  });

  it("5 PCs race acquireInvoiceClaim while 3 others poll: every poll sees «no claim» or the WINNER's name, 30 rounds", async () => {
    const racers = [ANDREA, JEAN, ...RECEPCION];
    for (let round = 0; round < 30; round++) {
      const cid = `r-${round}`;
      const acquires = racers.map((who, i) => acquireInvoiceClaim(cid, `k${round}x${i}`, who).then(() => who));
      const polls = Array.from({ length: 12 }, () => stateOf(cid, DEVICE_A));
      const [won, seen] = await Promise.all([Promise.allSettled(acquires), Promise.all(polls)]);
      const winners = won.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      expect(winners).toHaveLength(1);
      for (const s of seen) {
        if (s.state === "PENDIENTE") expect(s).toEqual({ state: "PENDIENTE", reason: null, message: null });
        else expect(s).toMatchObject({ state: "EN_PROCESO", reason: "emitting", attemptName: NAMES[winners[0]] });
      }
      expect(await stateOf(cid)).toMatchObject({ state: "EN_PROCESO", attemptName: NAMES[winners[0]] });
    }
  });

  it("pending → emitted under polling: EN_PROCESO with the name, then FACTURADO without it", async () => {
    const attempt = await acquireInvoiceClaim("e-1", "ke1", ANDREA);
    const before = await stateOf("e-1");
    expect(before).toMatchObject({ state: "EN_PROCESO", attemptName: "Andrea" });
    const polls = Array.from({ length: 10 }, () => stateOf("e-1"));
    await pool!.query(`INSERT INTO invoices (invoice_id, consultation_id, status) VALUES ('INV-e1', 'e-1', 'Accepted')`);
    const [pinned, seen] = await Promise.all([markClaimEmitted(attempt, "INV-e1"), Promise.all(polls)]);
    expect(pinned).toBe(true);
    for (const s of seen) {
      if (s.state === "EN_PROCESO") expect(s.attemptName).toBe("Andrea");
      else {
        expect(s.state).toBe("FACTURADO");
        expect(s).not.toHaveProperty("attemptName");
      }
    }
    expect(await stateOf("e-1")).toEqual({ state: "FACTURADO", reason: null, message: null, invoiceId: "INV-e1" });
  });

  it("200 ids in one read, one row each, in a single statement", async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `bulk-${i}`);
    const snap = await readQueueState(ids, null, createDeadline(10_000));
    expect(snap.rows.size).toBe(200);
  });

  it("GET /api/queue-state end to end: another PC sees «Emitiendo · Andrea» right after the claim", async () => {
    const { GET } = await import("@/app/api/queue-state/route");
    const { TEST_JWT_SECRET, EMPLOYEE_SESSION, sessionRequest } = await import("@/test/sessionRequest");
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    const get = async () => {
      const req = await sessionRequest("/api/queue-state?ids=g-1,g-2", EMPLOYEE_SESSION);
      req.headers.set("x-device-id", DEVICE_B);
      const res = await GET(req);
      expect(res.status).toBe(200);
      return res.json();
    };
    expect((await get()).rows[0].queueState).toEqual({ state: "PENDIENTE", reason: null, message: null });
    await acquireInvoiceClaim("g-1", "kg1", ANDREA);
    const body = await get();
    expect(body.meta.queueState).toBe("ok");
    expect(body.rows[0].queueState).toMatchObject({ state: "EN_PROCESO", reason: "emitting", attemptName: "Andrea" });
    expect(body.rows[1]).toEqual({ id: "g-2", queueState: { state: "PENDIENTE", reason: null, message: null } });
  });

  it("F.2b: the cutoff comes in the same read — null as seeded, then the saved instant", async () => {
    expect((await readQueueState(["c-1"], null, createDeadline(10_000))).billingStartAt).toBeNull();
    await pool!.query(`UPDATE ${SCHEMA}.app_settings SET billing_start_at = '2026-10-20 08:00:00-05' WHERE id = 1`);
    const snap = await readQueueState(["c-1", "c-2"], null, createDeadline(10_000));
    expect(snap.billingStartAt?.toISOString()).toBe("2026-10-20T13:00:00.000Z");
    expect(snap.rows.size).toBe(2);
  });

  it("F.2b: GET /api/queue-state with a cutoff and no Provet facts on this instance ⇒ billable rows null, claims shown", async () => {
    await pool!.query(`UPDATE ${SCHEMA}.app_settings SET billing_start_at = '2026-10-20 08:00:00-05' WHERE id = 1`);
    await acquireInvoiceClaim("f-1", "kf1", ANDREA);
    const { GET } = await import("@/app/api/queue-state/route");
    const { TEST_JWT_SECRET, EMPLOYEE_SESSION, sessionRequest } = await import("@/test/sessionRequest");
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    const res = await GET(await sessionRequest("/api/queue-state?ids=f-1,f-2", EMPLOYEE_SESSION));
    const body = await res.json();
    expect(body.meta.queueState).toBe("ok");
    expect(body.rows[0].queueState).toMatchObject({ state: "EN_PROCESO", attemptName: "Andrea" });
    expect(body.rows[1]).toEqual({ id: "f-2", queueState: null });
  });

  it("F.2b: no app_settings row ⇒ settings_missing (the route answers unavailable), never «no cutoff»", async () => {
    await pool!.query(`DELETE FROM ${SCHEMA}.app_settings`);
    try {
      await expect(readQueueState(["c-1"], null, createDeadline(10_000))).rejects.toMatchObject({ code: "settings_missing" });
    } finally {
      await pool!.query(billingScript); // re-seeds id = 1 with no cutoff
    }
    expect((await readQueueState(["c-1"], null, createDeadline(10_000))).billingStartAt).toBeNull();
  });
});
