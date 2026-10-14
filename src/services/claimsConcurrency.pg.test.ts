import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";

/**
 * M.1 (§16.1, §16.3-E nivel 1) — the REAL claim functions of `invoiceClaims.ts`
 * and `creditNoteClaims.ts` raced against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run claimsConcurrency.pg`); skipped
 * otherwise. Creates and drops its own tables in a throwaway schema.
 *
 * S1/S1b/S5/S6 (+ E11) pin the mutex. S2–S4 (M.2a) pin the fence on the
 * emission's post-Siigo writes (E8): an attempt whose claim an admin released
 * mid-flight never pins, marks or deletes the claim another request took —
 * not even when that request is its own retry with the same key (§H M.1-1).
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tm1_claims";
// `idleTimeoutMillis: 0` keeps the 30 warmed connections open for the whole file (pg-pool closes idle ones after 10 s).
const pool = url ? new Pool({ connectionString: url, max: 30, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const {
  acquireInvoiceClaim,
  acquireAnnulmentClaim,
  markClaimEmitted,
  markClaimUnknown,
  releaseInvoiceClaim,
  releaseClaimAsAdmin,
  ConsultationAlreadyClaimedError,
  AnnulmentNotAllowedError,
  AnnulmentBlockedByCreditNoteError,
} = await import("./invoiceClaims");
const { acquireCreditNoteClaim, CreditNoteClaimConflictError, CreditNoteExceedsInvoiceError, CreditNotePreconditionError } =
  await import("./creditNoteClaims");

type Settled<T> = PromiseSettledResult<T>;
const won = <T>(rs: Settled<T>[]) => rs.filter((r) => r.status === "fulfilled").length;
const reasons = <T>(rs: Settled<T>[]) => rs.flatMap((r) => (r.status === "rejected" ? [r.reason as unknown] : []));

async function claimRow(consultationId: string) {
  const r = await pool!.query<{ status: string; idempotency_key: string | null; invoice_id: string | null }>(
    "SELECT status, idempotency_key, invoice_id FROM invoice_claims WHERE consultation_id = $1",
    [consultationId],
  );
  return r.rows[0] ?? null;
}

async function seedEmitted(consultationId: string, invoiceId: string): Promise<void> {
  await pool!.query(
    `INSERT INTO invoice_claims (consultation_id, status, idempotency_key, invoice_id, resolved_at)
     VALUES ($1, 'emitted', 'k-seed', $2, now())`,
    [consultationId, invoiceId],
  );
}

const partial = (consultationId: string, provetId: string, amountCents: number, invoiceTotalCents = 10_000) => ({
  provetCreditNoteId: provetId,
  consultationId,
  siigoInvoiceId: `INV-${consultationId}`,
  dianReason: 2,
  idempotencyKey: `k-${provetId}`,
  amountCents,
  invoiceTotalCents,
  actorUserId: null,
});

// 60 s per test: each loop is ~1,000 round-trips, past the 5 s default on a remote or CI database.
describe.skipIf(!url)("claims under real concurrency (Postgres)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    // Columns as production has them (SQL_T6_reconciliacion.sql, SQL_T8_identidad.sql,
    // SQL_C19_credit_note_claims.sql); only what these functions read or write.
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
        dian_reason smallint NOT NULL, idempotency_key text NOT NULL,
        amount_cents bigint NOT NULL CHECK (amount_cents > 0),
        claimed_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, last_error text,
        attempt_by uuid REFERENCES ${SCHEMA}.staff_users (id));
      CREATE INDEX ON ${SCHEMA}.credit_note_claims (siigo_invoice_id);`);
    // Open every connection up front so the races are not serialised by connection setup.
    const clients = await Promise.all(Array.from({ length: 30 }, () => pool!.connect()));
    clients.forEach((c) => c.release());
  }, 60_000);
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it.each([2, 5, 25])("S1 — %i simultaneous emissions of one consultation: exactly one wins, 40 rounds", async (n) => {
    for (let round = 0; round < 40; round++) {
      const cid = `s1-${n}-${round}`;
      const keys = Array.from({ length: n }, (_, i) => `k-${cid}-${i}`);
      const rs = await Promise.allSettled(keys.map((k) => acquireInvoiceClaim(cid, k, null)));
      expect(won(rs)).toBe(1);
      for (const e of reasons(rs)) {
        expect(e).toBeInstanceOf(ConsultationAlreadyClaimedError);
        expect((e as InstanceType<typeof ConsultationAlreadyClaimedError>).claim?.status).toBe("pending");
      }
      const winner = keys[rs.findIndex((r) => r.status === "fulfilled")];
      expect(await claimRow(cid)).toMatchObject({ status: "pending", idempotency_key: winner, invoice_id: null });
    }
  });

  it("S1b — 5 simultaneous re-claims of an annulled consultation: exactly one wins, 40 rounds", async () => {
    for (let round = 0; round < 40; round++) {
      const cid = `s1b-${round}`;
      await pool!.query(
        "INSERT INTO invoice_claims (consultation_id, status, idempotency_key, invoice_id) VALUES ($1, 'annulled', 'k-old', 'NC-1')",
        [cid],
      );
      const keys = Array.from({ length: 5 }, (_, i) => `k-${cid}-${i}`);
      const rs = await Promise.allSettled(keys.map((k) => acquireInvoiceClaim(cid, k, null)));
      expect(won(rs)).toBe(1);
      for (const e of reasons(rs)) expect(e).toBeInstanceOf(ConsultationAlreadyClaimedError);
      const winner = keys[rs.findIndex((r) => r.status === "fulfilled")];
      expect(await claimRow(cid)).toMatchObject({ status: "pending", idempotency_key: winner, invoice_id: null });
    }
  });

  it("S5 — annul ∥ partial credit note ∥ annul on one invoice: never both, 60 rounds", async () => {
    const split = { annulment: 0, partial: 0 };
    for (let round = 0; round < 60; round++) {
      const cid = `s5-${round}`;
      const inv = `INV-${cid}`;
      await seedEmitted(cid, inv);
      const [a1, p, a2] = await Promise.allSettled([
        acquireAnnulmentClaim(cid, inv, null),
        acquireCreditNoteClaim(partial(cid, `pcn-${cid}`, 3_000)),
        acquireAnnulmentClaim(cid, inv, null),
      ]);
      expect(won([a1, p, a2])).toBe(1);
      const partials = await pool!.query<{ status: string }>(
        "SELECT status FROM credit_note_claims WHERE siigo_invoice_id = $1",
        [inv],
      );
      if (p.status === "fulfilled") {
        split.partial++;
        for (const a of [a1, a2]) {
          expect(a.status === "rejected" && a.reason).toBeInstanceOf(AnnulmentBlockedByCreditNoteError);
        }
        expect((await claimRow(cid))?.status).toBe("emitted");
        expect(partials.rows).toEqual([{ status: "pending" }]);
      } else {
        split.annulment++;
        expect(p.reason).toBeInstanceOf(CreditNotePreconditionError);
        expect(p.reason).toMatchObject({ reason: "invoice_not_emitted", invoiceClaimStatus: "annulling" });
        const loser = [a1, a2].find((a) => a.status === "rejected") as PromiseRejectedResult;
        expect(loser.reason).toBeInstanceOf(AnnulmentNotAllowedError);
        expect(loser.reason).not.toBeInstanceOf(AnnulmentBlockedByCreditNoteError);
        expect(loser.reason.claim?.status).toBe("annulling");
        expect((await claimRow(cid))?.status).toBe("annulling");
        expect(partials.rowCount).toBe(0);
      }
    }
    expect(split.annulment + split.partial).toBe(60);
    console.info("[M.1] S5 ganadores:", split);
  });

  it("S5 (partial first) — once a partial credit note holds the invoice, two racing annulments are both blocked", async () => {
    // The race above lands on this branch only a few times in 60; this pins it deterministically.
    for (let round = 0; round < 20; round++) {
      const cid = `s5p-${round}`;
      const inv = `INV-${cid}`;
      await seedEmitted(cid, inv);
      await acquireCreditNoteClaim(partial(cid, `pcn-${cid}`, 3_000));
      const rs = await Promise.allSettled([acquireAnnulmentClaim(cid, inv, null), acquireAnnulmentClaim(cid, inv, null)]);
      expect(won(rs)).toBe(0);
      for (const e of reasons(rs)) {
        expect(e).toBeInstanceOf(AnnulmentBlockedByCreditNoteError);
        expect(e).toMatchObject({ provetCreditNoteIds: [`pcn-${cid}`] });
      }
      expect((await claimRow(cid))?.status).toBe("emitted");
    }
  });

  it("S6 — two different partial credit notes whose sum exceeds the invoice: one pending, one exceeds, 60 rounds", async () => {
    for (let round = 0; round < 60; round++) {
      const cid = `s6-${round}`;
      await seedEmitted(cid, `INV-${cid}`);
      const rs = await Promise.allSettled([
        acquireCreditNoteClaim(partial(cid, `pcn-${cid}-a`, 7_000)),
        acquireCreditNoteClaim(partial(cid, `pcn-${cid}-b`, 7_000)),
      ]);
      expect(won(rs)).toBe(1);
      const [e] = reasons(rs);
      expect(e).toBeInstanceOf(CreditNoteExceedsInvoiceError);
      expect(e).toMatchObject({ alreadyCreditedCents: 7_000, amountCents: 7_000, invoiceTotalCents: 10_000 });
      const rows = await pool!.query("SELECT status FROM credit_note_claims WHERE siigo_invoice_id = $1", [`INV-${cid}`]);
      expect(rows.rows).toEqual([{ status: "pending" }]);
    }
  });

  it("E11 — the same partial credit note from 5 devices: exactly one claim, the rest conflict, 40 rounds", async () => {
    for (let round = 0; round < 40; round++) {
      const cid = `e11-${round}`;
      await seedEmitted(cid, `INV-${cid}`);
      const rs = await Promise.allSettled(
        Array.from({ length: 5 }, (_, i) => acquireCreditNoteClaim({ ...partial(cid, `pcn-${cid}`, 3_000), idempotencyKey: `k-${i}` })),
      );
      expect(won(rs)).toBe(1);
      for (const e of reasons(rs)) expect(e).toBeInstanceOf(CreditNoteClaimConflictError);
      const rows = await pool!.query("SELECT status FROM credit_note_claims WHERE provet_credit_note_id = $1", [`pcn-${cid}`]);
      expect(rows.rows).toEqual([{ status: "pending" }]);
    }
  });

  /**
   * S2–S4 — admin «Desbloquear» on attempt A while it is still in flight, then
   * B takes the claim; A's late write must leave B's claim alone (E8, §16.1).
   * `same` = B is A's own retry with the same `X-Idempotency-Key` (§H M.1-1):
   * only `attempt_started_at` tells them apart.
   *
   * A's attempt is backdated 7 min so the setup still releases once M.3
   * refuses to unblock attempts under 6 min.
   */
  /** Backdates the attempt; returns its identity µs as stored now (what its acquire would have returned 7 min ago). */
  async function backdate7min(cid: string): Promise<string> {
    const r = await pool!.query<{ us: string }>(
      `UPDATE invoice_claims SET claimed_at = now() - interval '7 minutes', attempt_started_at = now() - interval '7 minutes'
       WHERE consultation_id = $1
       RETURNING (extract(epoch FROM attempt_started_at) * 1000000)::bigint::text AS us`,
      [cid],
    );
    return r.rows[0].us;
  }

  async function adminUnblockMidFlight(cid: string, keyB: string) {
    const acquired = await acquireInvoiceClaim(cid, "kA", null);
    const a = { ...acquired, attemptStartedUs: await backdate7min(cid) };
    const released = await releaseClaimAsAdmin(cid);
    if (released.outcome !== "released" || released.previous.status !== "pending") throw new Error(`setup: ${JSON.stringify(released)}`);
    const b = await acquireInvoiceClaim(cid, keyB, null);
    return { a, b };
  }

  it("S2–S4 control — without the admin unblock, A's identity does close its own claim", async () => {
    const acquired = await acquireInvoiceClaim("s2s4-control", "kA", null);
    expect(await markClaimEmitted({ ...acquired, attemptStartedUs: await backdate7min("s2s4-control") }, "INV-A")).toBe(true);
  });

  it("S2–S4 setup — after the admin unblock, B holds a fresh pending claim with its own identity", async () => {
    const { a, b } = await adminUnblockMidFlight("s2s4-setup", "kA");
    expect(await claimRow("s2s4-setup")).toEqual({ status: "pending", idempotency_key: "kA", invoice_id: null });
    expect(b.attemptStartedUs).not.toBe(a.attemptStartedUs);
    expect(b).toMatchObject({ consultationId: "s2s4-setup", idempotencyKey: "kA" });
  });

  it("the identity is exact: acquire's µs is the stored attempt_started_at, and the fence accepts it", async () => {
    const a = await acquireInvoiceClaim("fence-exact", "kX", null);
    const stored = await pool!.query<{ us: string }>(
      "SELECT (extract(epoch FROM attempt_started_at) * 1000000)::bigint::text AS us FROM invoice_claims WHERE consultation_id = 'fence-exact'",
    );
    expect(a.attemptStartedUs).toBe(stored.rows[0].us);
    expect(await markClaimEmitted(a, "INV-X")).toBe(true);
    expect(await claimRow("fence-exact")).toEqual({ status: "emitted", idempotency_key: "kX", invoice_id: "INV-X" });
  });

  it("the fence refuses a write one microsecond off", async () => {
    const a = await acquireInvoiceClaim("fence-us", "kY", null);
    const off = { ...a, attemptStartedUs: String(BigInt(a.attemptStartedUs) + BigInt(1)) };
    expect(await markClaimUnknown(off, "x")).toBe(false);
    expect(await releaseInvoiceClaim(off)).toBe(false);
    expect(await markClaimEmitted(off, "INV-Y")).toBe(false);
    expect(await claimRow("fence-us")).toEqual({ status: "pending", idempotency_key: "kY", invoice_id: null });
  });

  describe.each([
    ["another device (new key)", "kB"],
    ["A's own retry (same key)", "kA"],
  ])("B = %s", (_label, keyB) => {
    it("S2 — A's late success does not pin its invoice onto B's claim", async () => {
      const cid = `s2-${keyB}`;
      const { a } = await adminUnblockMidFlight(cid, keyB);
      expect(await markClaimEmitted(a, "INV-A")).toBe(false);
      expect(await claimRow(cid)).toEqual({ status: "pending", idempotency_key: keyB, invoice_id: null });
    });

    it("S3 — A's late proven 4xx does not delete B's live claim", async () => {
      const cid = `s3-${keyB}`;
      const { a } = await adminUnblockMidFlight(cid, keyB);
      expect(await releaseInvoiceClaim(a)).toBe(false);
      expect(await claimRow(cid)).toEqual({ status: "pending", idempotency_key: keyB, invoice_id: null });
    });

    it("S4 — A's late timeout does not turn B's emitted claim into unknown", async () => {
      const cid = `s4-${keyB}`;
      const { a, b } = await adminUnblockMidFlight(cid, keyB);
      expect(await markClaimEmitted(b, "INV-B")).toBe(true);
      expect(await markClaimUnknown(a, "timeout de A")).toBe(false);
      expect(await claimRow(cid)).toEqual({ status: "emitted", idempotency_key: keyB, invoice_id: "INV-B" });
    });

    it("S4b — A's late timeout does not wedge B's in-flight claim as unknown", async () => {
      const cid = `s4b-${keyB}`;
      const { a, b } = await adminUnblockMidFlight(cid, keyB);
      expect(await markClaimUnknown(a, "timeout de A")).toBe(false);
      expect(await releaseInvoiceClaim(b)).toBe(true);
      expect(await claimRow(cid)).toBeNull();
    });
  });

  it("once emitted, the attempt's own late unknown/release miss; re-pinning the same invoice matches, another does not", async () => {
    const a = await acquireInvoiceClaim("fence-once", "kZ", null);
    expect(await markClaimEmitted(a, "INV-Z")).toBe(true);
    expect(await markClaimUnknown(a, "tarde")).toBe(false);
    expect(await releaseInvoiceClaim(a)).toBe(false);
    expect(await markClaimEmitted(a, "INV-Z")).toBe(true);
    expect(await markClaimEmitted(a, "INV-OTRA")).toBe(false);
    expect(await claimRow("fence-once")).toEqual({ status: "emitted", idempotency_key: "kZ", invoice_id: "INV-Z" });
  });

  it("a re-claim after an annulment is a new attempt: the previous emission's identity no longer matches", async () => {
    const old = await acquireInvoiceClaim("fence-reclaim", "kR", null);
    await pool!.query(
      "UPDATE invoice_claims SET status = 'annulled', attempt_started_at = attempt_started_at - interval '1 hour' WHERE consultation_id = 'fence-reclaim'",
    );
    const fresh = await acquireInvoiceClaim("fence-reclaim", "kR", null);
    expect(fresh.attemptStartedUs).not.toBe(old.attemptStartedUs);
    expect(await markClaimEmitted({ ...old, attemptStartedUs: String(BigInt(old.attemptStartedUs) - BigInt(3_600_000_000)) }, "INV-OLD")).toBe(false);
    expect(await markClaimEmitted(fresh, "INV-NEW")).toBe(true);
  });
});
