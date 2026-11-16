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
 * M.2b — the same for the annulment (C-10) and the partial credit note (C-19).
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
  closeAnnulmentClaim,
  releaseAnnulmentClaim,
  ConsultationAlreadyClaimedError,
  AnnulmentNotAllowedError,
  AnnulmentBlockedByCreditNoteError,
} = await import("./invoiceClaims");
const {
  acquireCreditNoteClaim,
  closeCreditNoteClaim,
  markCreditNoteUnknown,
  releaseCreditNoteClaim,
  releaseCreditNoteClaimAsAdmin,
  CreditNoteClaimConflictError,
  CreditNoteExceedsInvoiceError,
  CreditNotePreconditionError,
} = await import("./creditNoteClaims");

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
  await pool!.query("INSERT INTO invoices (invoice_id, payment_mode) VALUES ($1, 'contado') ON CONFLICT DO NOTHING", [invoiceId]);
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
      CREATE INDEX ON ${SCHEMA}.credit_note_claims (siigo_invoice_id);
      -- P4/A2 T4 — the credit-mode block reads \`invoices.payment_mode\` inside both claim transactions.
      CREATE TABLE ${SCHEMA}.invoices (invoice_id text PRIMARY KEY, payment_mode text CHECK (payment_mode IS NULL OR payment_mode IN ('contado', 'credito')));
      -- M.3 — the admin unblock reads the reconciler's verdict (\`ABSENT_PROVEN\`) from here.
      CREATE TABLE ${SCHEMA}.audit_events (
        id bigserial PRIMARY KEY, occurred_at timestamptz NOT NULL DEFAULT now(), event text NOT NULL,
        outcome text NOT NULL DEFAULT 'ok', code text, consultation_id text);`);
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
      expect(won<unknown>([a1, p, a2])).toBe(1);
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

  /** M.3 — what a real unblock now needs: the reconciler's verdict that the attempt's document is absent. */
  async function proveAbsent(cid: string): Promise<void> {
    await pool!.query("UPDATE invoice_claims SET reconcile_absent_count = 2 WHERE consultation_id = $1", [cid]);
    await pool!.query("INSERT INTO audit_events (event, code, consultation_id) VALUES ('claim.reconcile', 'absent_proven', $1)", [cid]);
  }

  async function adminUnblockMidFlight(cid: string, keyB: string) {
    const acquired = await acquireInvoiceClaim(cid, "kA", null);
    const a = { ...acquired, attemptStartedUs: await backdate7min(cid) };
    await proveAbsent(cid);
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
  /**
   * M.2b — annulment. A annuls INV-1; an admin releases its `annulling` claim
   * mid-flight (no reason yet ⇒ releasable); the consultation is re-billed
   * (INV-2) and B annuls it. A's late writes must leave B's annulment alone:
   * closing it would void INV-2 with A's credit note, reverting it would let a
   * third request annul INV-2 again while B's credit note is in flight.
   */
  async function annulmentUnblockedMidFlight(cid: string) {
    await seedEmitted(cid, "INV-1");
    await acquireAnnulmentClaim(cid, "INV-1", null);
    // RELIABLE_START for an annulment: its start is after the emission's claimed_at.
    const r = await pool!.query<{ us: string }>(
      `UPDATE invoice_claims SET claimed_at = now() - interval '8 minutes', attempt_started_at = now() - interval '7 minutes'
       WHERE consultation_id = $1
       RETURNING (extract(epoch FROM attempt_started_at) * 1000000)::bigint::text AS us`,
      [cid],
    );
    const a = { consultationId: cid, attemptStartedUs: r.rows[0].us };
    await proveAbsent(cid);
    // M.3 — a proven dead annulment goes back to `emitted` on its invoice (not deleted); B then annuls it anew.
    const released = await releaseClaimAsAdmin(cid);
    if (released.outcome !== "released" || released.previous.status !== "annulling" || !released.restoredToEmitted) {
      throw new Error(`setup: ${JSON.stringify(released)}`);
    }
    const b = await acquireAnnulmentClaim(cid, "INV-1", null);
    return { a, b };
  }

  const annulmentRow = async (cid: string) =>
    (
      await pool!.query<{ status: string; invoice_id: string | null; last_error: string | null }>(
        "SELECT status, invoice_id, last_error FROM invoice_claims WHERE consultation_id = $1",
        [cid],
      )
    ).rows[0] ?? null;

  const ncA = (status: string) => ({ creditNoteId: "NC-A", invoiceId: "INV-1", creditNoteStatus: status });

  it("annulment setup — B holds a fresh annulling claim on INV-1 with its own identity", async () => {
    const { a, b } = await annulmentUnblockedMidFlight("ann-setup");
    expect(b.attemptStartedUs).not.toBe(a.attemptStartedUs);
    expect(await annulmentRow("ann-setup")).toEqual({ status: "annulling", invoice_id: "INV-1", last_error: null });
  });

  it("S2 (annulment) — A's late accepted credit note does not close B's annulment", async () => {
    const { a, b } = await annulmentUnblockedMidFlight("ann-s2");
    expect(await closeAnnulmentClaim(a, ncA("Accepted"))).toBe(false);
    expect(await annulmentRow("ann-s2")).toEqual({ status: "annulling", invoice_id: "INV-1", last_error: null });
    expect(await closeAnnulmentClaim(b, { creditNoteId: "NC-B", invoiceId: "INV-1", creditNoteStatus: "Accepted" })).toBe(true);
    expect(await annulmentRow("ann-s2")).toMatchObject({ status: "annulled", invoice_id: "NC-B" });
  });

  it("S2b (annulment) — A's late unaccepted credit note does not pin its reason on B's annulment", async () => {
    // A reason would make B's claim non-releasable and invisible to the reconciler (`last_error IS NULL`).
    const { a } = await annulmentUnblockedMidFlight("ann-s2b");
    expect(await closeAnnulmentClaim(a, ncA("Rejected"))).toBe(false);
    expect(await annulmentRow("ann-s2b")).toEqual({ status: "annulling", invoice_id: "INV-1", last_error: null });
  });

  it("S3 (annulment) — A's late proven absence does not revert B's annulment to emitted", async () => {
    const { a, b } = await annulmentUnblockedMidFlight("ann-s3");
    expect(await releaseAnnulmentClaim(a)).toBe(false);
    expect(await annulmentRow("ann-s3")).toEqual({ status: "annulling", invoice_id: "INV-1", last_error: null });
    expect(await releaseAnnulmentClaim(b)).toBe(true);
    expect(await annulmentRow("ann-s3")).toEqual({ status: "emitted", invoice_id: "INV-1", last_error: null });
  });

  it("annulment identity: exact µs closes, one µs off misses; the attempt's own re-close is idempotent", async () => {
    await seedEmitted("ann-fence", "INV-F");
    const a = await acquireAnnulmentClaim("ann-fence", "INV-F", null);
    const stored = await pool!.query<{ us: string }>(
      "SELECT (extract(epoch FROM attempt_started_at) * 1000000)::bigint::text AS us FROM invoice_claims WHERE consultation_id = 'ann-fence'",
    );
    expect(a).toEqual({ consultationId: "ann-fence", attemptStartedUs: stored.rows[0].us });
    const off = { ...a, attemptStartedUs: String(BigInt(a.attemptStartedUs) + BigInt(1)) };
    const nc = { creditNoteId: "NC-F", invoiceId: "INV-F", creditNoteStatus: "Accepted" };
    expect(await releaseAnnulmentClaim(off)).toBe(false);
    expect(await closeAnnulmentClaim(off, nc)).toBe(false);
    expect(await closeAnnulmentClaim(a, nc)).toBe(true);
    expect(await closeAnnulmentClaim(a, nc)).toBe(true);
    expect(await closeAnnulmentClaim(a, { ...nc, creditNoteId: "NC-OTRA" })).toBe(false);
    expect(await releaseAnnulmentClaim(a)).toBe(false);
    expect(await annulmentRow("ann-fence")).toEqual({ status: "annulled", invoice_id: "NC-F", last_error: null });
  });

  it("annulment: a bare consultation id (DIAN pass, reconciler) still closes an annulling claim unfenced", async () => {
    await seedEmitted("ann-bare", "INV-G");
    await acquireAnnulmentClaim("ann-bare", "INV-G", null);
    expect(await closeAnnulmentClaim("ann-bare", { creditNoteId: "NC-G", invoiceId: "INV-G", creditNoteStatus: "Accepted" })).toBe(true);
    expect(await annulmentRow("ann-bare")).toMatchObject({ status: "annulled", invoice_id: "NC-G" });
  });

  /**
   * M.2b — partial credit note. A takes Provet credit note `pcn`; an admin
   * releases its `pending` claim mid-flight; B takes the same `pcn`. A's late
   * writes must leave B's claim alone — also when B is A's own retry (same key).
   */
  const pcnRow = async (pcn: string) =>
    (
      await pool!.query<{ status: string; idempotency_key: string; siigo_credit_note_id: string | null }>(
        "SELECT status, idempotency_key, siigo_credit_note_id FROM credit_note_claims WHERE provet_credit_note_id = $1",
        [pcn],
      )
    ).rows[0] ?? null;

  async function partialUnblockedMidFlight(cid: string, keyB: string) {
    await seedEmitted(cid, `INV-${cid}`);
    const pcn = `pcn-${cid}`;
    const acquired = await acquireCreditNoteClaim({ ...partial(cid, pcn, 3_000), idempotencyKey: "kA" });
    const r = await pool!.query<{ us: string }>(
      `UPDATE credit_note_claims SET claimed_at = now() - interval '7 minutes' WHERE provet_credit_note_id = $1
       RETURNING (extract(epoch FROM claimed_at) * 1000000)::bigint::text AS us`,
      [pcn],
    );
    const a = { ...acquired, claimedUs: r.rows[0].us };
    const released = await releaseCreditNoteClaimAsAdmin(pcn);
    if (released.outcome !== "released" || released.previous.status !== "pending") throw new Error(`setup: ${JSON.stringify(released)}`);
    const b = await acquireCreditNoteClaim({ ...partial(cid, pcn, 3_000), idempotencyKey: keyB });
    return { pcn, a, b, close: (status: string) => ({ siigoCreditNoteId: "NC-A", siigoInvoiceId: `INV-${cid}`, creditNoteStatus: status }) };
  }

  describe.each([
    ["another device (new key)", "kB"],
    ["A's own retry (same key)", "kA"],
  ])("partial credit note, B = %s", (_label, keyB) => {
    it("setup — B holds a fresh pending claim with its own identity", async () => {
      const { pcn, a, b } = await partialUnblockedMidFlight(`pcn-setup-${keyB}`, keyB);
      expect(b.claimedUs).not.toBe(a.claimedUs);
      expect(b).toMatchObject({ provetCreditNoteId: pcn, idempotencyKey: keyB });
      expect(await pcnRow(pcn)).toEqual({ status: "pending", idempotency_key: keyB, siigo_credit_note_id: null });
    });

    it.each(["Accepted", "Rejected", "Draft"])("S2 — A's late %s credit note is not pinned onto B's claim", async (status) => {
      const { pcn, a, close } = await partialUnblockedMidFlight(`pcn-s2-${status}-${keyB}`, keyB);
      expect(await closeCreditNoteClaim(a, close(status))).toBe(false);
      expect(await pcnRow(pcn)).toEqual({ status: "pending", idempotency_key: keyB, siigo_credit_note_id: null });
    });

    it("S3 — A's late proven 4xx does not delete B's live claim", async () => {
      const { pcn, a } = await partialUnblockedMidFlight(`pcn-s3-${keyB}`, keyB);
      expect(await releaseCreditNoteClaim(a)).toBe(false);
      expect(await pcnRow(pcn)).toEqual({ status: "pending", idempotency_key: keyB, siigo_credit_note_id: null });
    });

    it("S4 — A's late timeout does not turn B's resolved claim into unknown", async () => {
      const { pcn, a, b, close } = await partialUnblockedMidFlight(`pcn-s4-${keyB}`, keyB);
      expect(await closeCreditNoteClaim(b, { ...close("Accepted"), siigoCreditNoteId: "NC-B" })).toBe(true);
      expect(await markCreditNoteUnknown(a, "timeout de A")).toBe(false);
      expect(await pcnRow(pcn)).toEqual({ status: "resolved", idempotency_key: keyB, siigo_credit_note_id: "NC-B" });
    });

    it("S4b — A's late timeout does not wedge B's in-flight claim as unknown", async () => {
      const { pcn, a, b } = await partialUnblockedMidFlight(`pcn-s4b-${keyB}`, keyB);
      expect(await markCreditNoteUnknown(a, "timeout de A")).toBe(false);
      expect(await releaseCreditNoteClaim(b)).toBe(true);
      expect(await pcnRow(pcn)).toBeNull();
    });
  });

  it("partial identity: exact µs closes, one µs off misses; the attempt's own re-close is idempotent", async () => {
    await seedEmitted("pcn-fence", "INV-pcn-fence");
    const a = await acquireCreditNoteClaim({ ...partial("pcn-fence", "pcn-F", 3_000), idempotencyKey: "kF" });
    const stored = await pool!.query<{ us: string }>(
      "SELECT (extract(epoch FROM claimed_at) * 1000000)::bigint::text AS us FROM credit_note_claims WHERE provet_credit_note_id = 'pcn-F'",
    );
    expect(a).toEqual({ provetCreditNoteId: "pcn-F", idempotencyKey: "kF", claimedUs: stored.rows[0].us });
    const off = { ...a, claimedUs: String(BigInt(a.claimedUs) + BigInt(1)) };
    const close = { siigoCreditNoteId: "NC-F", siigoInvoiceId: "INV-pcn-fence", creditNoteStatus: "Rejected" };
    expect(await markCreditNoteUnknown(off, "x")).toBe(false);
    expect(await releaseCreditNoteClaim(off)).toBe(false);
    expect(await closeCreditNoteClaim(off, close)).toBe(false);
    expect(await closeCreditNoteClaim(a, close)).toBe(true);
    expect(await closeCreditNoteClaim(a, close)).toBe(true);
    // Not a re-run of the same close: another state or another document misses.
    expect(await closeCreditNoteClaim(a, { ...close, creditNoteStatus: "Accepted" })).toBe(false);
    expect(await closeCreditNoteClaim(a, { ...close, siigoCreditNoteId: "NC-OTRA" })).toBe(false);
    expect(await markCreditNoteUnknown(a, "tarde")).toBe(false);
    expect(await releaseCreditNoteClaim(a)).toBe(false);
    expect(await pcnRow("pcn-F")).toEqual({ status: "rejected", idempotency_key: "kF", siigo_credit_note_id: "NC-F" });
  });

  /**
   * M.3 (§16.3-B, Q1 of §16.6) — the admin unblock never deletes an attempt that may still be running, nor an
   * `unknown` the reconciler has not proven absent (an ambiguous one is the manual exception).
   */
  describe("M.3 — admin unblock", () => {
    const age = (cid: string, minutes: number, extra = "") =>
      pool!.query(
        `UPDATE invoice_claims SET claimed_at = now() - $2::int * interval '1 minute',
           attempt_started_at = now() - $2::int * interval '1 minute' ${extra} WHERE consultation_id = $1`,
        [cid, minutes],
      );

    it("a pending attempt: 1 min refused as in flight; 7 min without proof refused as unproven; proven → released", async () => {
      await acquireInvoiceClaim("m3-pend", "k1", null);
      await age("m3-pend", 1);
      expect(await releaseClaimAsAdmin("m3-pend")).toEqual({ outcome: "refused_in_flight", minutesSinceStart: 1 });
      expect(await claimRow("m3-pend")).toMatchObject({ status: "pending", idempotency_key: "k1" });
      // Old is not proof: the lambda may have died after Siigo created the invoice (review of 6e9e9c8).
      await age("m3-pend", 7);
      expect(await releaseClaimAsAdmin("m3-pend")).toEqual({ outcome: "refused_unproven" });
      expect(await claimRow("m3-pend")).toMatchObject({ status: "pending" });
      await proveAbsent("m3-pend");
      expect(await releaseClaimAsAdmin("m3-pend")).toMatchObject({ outcome: "released", previous: { status: "pending" } });
      expect(await claimRow("m3-pend")).toBeNull();
    });

    it("the window edge, even with proof: 5 min refused as in flight, 6 min released (database clock)", async () => {
      await acquireInvoiceClaim("m3-edge", "k1", null);
      await age("m3-edge", 5);
      await proveAbsent("m3-edge");
      expect(await releaseClaimAsAdmin("m3-edge")).toMatchObject({ outcome: "refused_in_flight" });
      await age("m3-edge", 6);
      expect(await releaseClaimAsAdmin("m3-edge")).toMatchObject({ outcome: "released" });
    });

    it("a dead annulment (no reason): 1 min in flight; old without proof unproven; proven → back to emitted, not deleted", async () => {
      await seedEmitted("m3-ann", "INV-m3");
      await acquireAnnulmentClaim("m3-ann", "INV-m3", null);
      const start = (min: number) =>
        pool!.query(
          `UPDATE invoice_claims SET claimed_at = now() - interval '2 hours', attempt_started_at = now() - $1::int * interval '1 minute'
           WHERE consultation_id = 'm3-ann'`,
          [min],
        );
      await start(1);
      expect(await releaseClaimAsAdmin("m3-ann")).toEqual({ outcome: "refused_in_flight", minutesSinceStart: 1 });
      await start(7);
      expect(await releaseClaimAsAdmin("m3-ann")).toEqual({ outcome: "refused_unproven" });
      await proveAbsent("m3-ann");
      expect(await releaseClaimAsAdmin("m3-ann")).toEqual({
        outcome: "released", previous: { status: "annulling", invoiceId: "INV-m3" }, restoredToEmitted: true,
      });
      // The invoice is alive: the consultation stays billed, never billable again by an unblock.
      expect(await claimRow("m3-ann")).toMatchObject({ status: "emitted", invoice_id: "INV-m3" });
      await expect(acquireInvoiceClaim("m3-ann", "k2", null)).rejects.toBeInstanceOf(ConsultationAlreadyClaimedError);
    });

    it("an unknown without the reconciler's proof is refused (unproven), however old", async () => {
      await acquireInvoiceClaim("m3-unk", "k1", null);
      await pool!.query(
        `UPDATE invoice_claims SET status = 'unknown', last_error = 'timeout',
           claimed_at = now() - interval '2 hours', attempt_started_at = now() - interval '2 hours',
           reconcile_absent_count = 1 WHERE consultation_id = 'm3-unk'`,
      );
      expect(await releaseClaimAsAdmin("m3-unk")).toEqual({ outcome: "refused_unproven" });
      // Two absent scans but no `absent_proven` verdict: still refused.
      await pool!.query("UPDATE invoice_claims SET reconcile_absent_count = 2 WHERE consultation_id = 'm3-unk'");
      expect(await releaseClaimAsAdmin("m3-unk")).toEqual({ outcome: "refused_unproven" });
      // A verdict OLDER than the attempt belongs to a previous one: still refused.
      await pool!.query(
        `INSERT INTO audit_events (occurred_at, event, code, consultation_id)
         VALUES (now() - interval '3 hours', 'claim.reconcile', 'absent_proven', 'm3-unk')`,
      );
      expect(await releaseClaimAsAdmin("m3-unk")).toEqual({ outcome: "refused_unproven" });
      // The latest verdict says something else: still refused.
      await pool!.query("INSERT INTO audit_events (event, code, consultation_id) VALUES ('claim.reconcile', 'absent_proven', 'm3-unk')");
      await pool!.query("INSERT INTO audit_events (event, code, consultation_id) VALUES ('claim.reconcile', 'absent', 'm3-unk')");
      expect(await releaseClaimAsAdmin("m3-unk")).toEqual({ outcome: "refused_unproven" });
      expect(await claimRow("m3-unk")).toMatchObject({ status: "unknown" });
      // The latest verdict, for this attempt, with the streak standing: released.
      await pool!.query("INSERT INTO audit_events (event, code, consultation_id) VALUES ('claim.reconcile', 'absent_proven', 'm3-unk')");
      expect(await releaseClaimAsAdmin("m3-unk")).toMatchObject({ outcome: "released", previous: { status: "unknown" } });
    });

    it("an ambiguous unknown (Siigo holds several documents) is the manual exception: released", async () => {
      await acquireInvoiceClaim("m3-amb", "k1", null);
      await pool!.query(
        `UPDATE invoice_claims SET status = 'unknown',
           last_error = 'Siigo tiene 2 facturas con la marca X; no se eligió ninguna.' WHERE consultation_id = 'm3-amb'`,
      );
      expect(await releaseClaimAsAdmin("m3-amb")).toMatchObject({ outcome: "released", previous: { status: "unknown" } });
      // The emission route's own wording of the same situation (409 → markClaimUnknown) counts too.
      await acquireInvoiceClaim("m3-amb2", "k1", null);
      await pool!.query(
        `UPDATE invoice_claims SET status = 'unknown',
           last_error = 'La verificación encontró 2 facturas con la misma marca; revise Siigo.' WHERE consultation_id = 'm3-amb2'`,
      );
      expect(await releaseClaimAsAdmin("m3-amb2")).toMatchObject({ outcome: "released" });
    });

    it("emitted and an unconfirmed annulment keep their own refusals", async () => {
      await seedEmitted("m3-emi", "INV-e");
      expect(await releaseClaimAsAdmin("m3-emi")).toEqual({ outcome: "refused_emitted" });
      expect(await releaseClaimAsAdmin("m3-none")).toEqual({ outcome: "not_found" });
    });

    it("a partial credit note pending for 1 min is refused; at 7 min released; an unknown without document stays manual", async () => {
      await seedEmitted("m3-pcn", "INV-m3-pcn");
      await acquireCreditNoteClaim(partial("m3-pcn", "pcn-m3", 3_000));
      await pool!.query("UPDATE credit_note_claims SET claimed_at = now() - interval '1 minute' WHERE provet_credit_note_id = 'pcn-m3'");
      expect(await releaseCreditNoteClaimAsAdmin("pcn-m3")).toEqual({ outcome: "refused_in_flight", minutesSinceStart: 1 });
      expect(await pcnRow("pcn-m3")).toMatchObject({ status: "pending" });
      await pool!.query("UPDATE credit_note_claims SET claimed_at = now() - interval '7 minutes' WHERE provet_credit_note_id = 'pcn-m3'");
      expect(await releaseCreditNoteClaimAsAdmin("pcn-m3")).toMatchObject({ outcome: "released", previous: { status: "pending" } });
      // Q5 — no reconciler for partial credit notes: an `unknown` without a document is the admin's call.
      await acquireCreditNoteClaim({ ...partial("m3-pcn", "pcn-m3", 3_000), idempotencyKey: "k2" });
      await pool!.query("UPDATE credit_note_claims SET status = 'unknown' WHERE provet_credit_note_id = 'pcn-m3'");
      expect(await releaseCreditNoteClaimAsAdmin("pcn-m3")).toMatchObject({ outcome: "released", previous: { status: "unknown" } });
    });
  });
});
