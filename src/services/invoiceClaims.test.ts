import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * H-19 — `invoice_claims` had no dedicated test file in the whole project;
 * every guard was only exercised indirectly through route tests whose
 * `queryMock` decided its return value by call order or by matching on the
 * FUNCTION being tested, never by actually reading the WHERE clause in the
 * SQL sent. Manual mutation testing on C-10 confirmed the gap: deleting
 * `AND status = 'emitted'` from `acquireAnnulmentClaim` (or the analogous
 * `WHERE invoice_claims.status = 'annulled'` in `acquireInvoiceClaim`'s
 * conditional upsert) survived the full suite untouched.
 *
 * This file closes it two ways for every guarded query:
 *   1. A direct assertion on the literal SQL text sent to `queryMock`,
 *      so a deleted/reworded clause fails immediately and visibly.
 *   2. A fake pool whose behavior is DERIVED FROM the SQL string itself
 *      (regex over the real `SET status = 'x'` / `AND status = 'y'` /
 *      `status <> 'y'` fragments), not from which exported function is
 *      under test. If a guard clause is removed from the source query, the
 *      fake's regex stops matching it and the fake reproduces exactly what
 *      real Postgres would do without that clause — an unconditional
 *      write — so the behavioral assertions fail too, independent of (1).
 */

interface FakeRow {
  status: string;
  invoice_id: string | null;
  claimed_at: Date;
  last_error: string | null;
  /** Task 8.9 — absent on seeded rows that predate it. */
  attempt_by?: string | null;
  /** M.2a — the attempt identity the post-Siigo writes are fenced on. */
  idempotency_key?: string | null;
  attempt_us?: string;
}

const { queryMock, claims, seed, creditNoteClaims, releaseMock, paymentModes } = vi.hoisted(() => {
  const claims = new Map<string, FakeRow>();
  /** C-19 — credit_note_claims rows keyed by Provet NC id: { siigo_invoice_id, status }. */
  const creditNoteClaims = new Map<string, { siigo_invoice_id: string; status: string }>();
  /** P4/A2 T4 — `invoices.payment_mode` by invoice id; absent = `'contado'`, `"no-row"` = no `invoices` row. */
  const paymentModes = new Map<string, string | null>();
  const releaseMock = vi.fn();
  // M.2a — each claim gets its own `attempt_started_at`, as `now()` of its own statement would.
  let clock = 1_700_000_000_000_000;
  const nextUs = () => String((clock += 1));

  /**
   * M.2a — `consultation_id = $1 AND status = 'pending' AND idempotency_key = $2
   * AND <µs> = $3::bigint`, read from the SQL: a dropped clause stops being checked.
   * M.2b — the annulment's fence: the µs at whatever `$n` the SQL names.
   */
  const ANNULLED_ARM = /AND \(status = 'annulling' OR \(status = 'annulled' AND invoice_id = \$2\)\)/;
  function fenceRefuses(sql: string, params: unknown[], row: FakeRow): boolean {
    if (/idempotency_key\s*=\s*\$2/.test(sql) && row.idempotency_key !== params[1]) return true;
    const usSlot = sql.match(/attempt_started_at\) \* 1000000\)::bigint\s*=\s*\$(\d+)::bigint/)?.[1];
    if (usSlot && row.attempt_us !== params[Number(usSlot) - 1]) return true;
    // `markClaimEmitted`: pending, or already pinned to this same invoice (idempotent re-pin).
    if (/AND \(status = 'pending' OR \(status = 'emitted' AND invoice_id = \$4\)\)/.test(sql)) {
      return !(row.status === "pending" || (row.status === "emitted" && row.invoice_id === params[3]));
    }
    // M.2b — fenced `markClaimAnnulled`: annulling, or already annulled with this same credit note.
    if (ANNULLED_ARM.test(sql)) return !(row.status === "annulling" || (row.status === "annulled" && row.invoice_id === params[1]));
    return false;
  }

  function seed(id: string, row: Partial<FakeRow> & { status: string }) {
    claims.set(id, {
      invoice_id: null,
      claimed_at: new Date("2026-09-01T12:00:00Z"),
      last_error: null,
      ...row,
    });
  }

  const queryMock = vi.fn(async (sql: string, params: unknown[] = []) => {
    const id = String(params[0] ?? "");
    const trimmed = sql.trim();
    if (trimmed === "BEGIN" || trimmed === "COMMIT" || trimmed === "ROLLBACK") return { rowCount: 0, rows: [] };
    if (trimmed.startsWith("SELECT payment_mode FROM invoices WHERE invoice_id = $1")) {
      const mode = paymentModes.has(id) ? paymentModes.get(id) : "contado";
      return mode === "no-row" ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ payment_mode: mode }] };
    }

    // C-19 — the shared row lock. Returns the row; the lock itself is Postgres's job.
    if (trimmed.startsWith("SELECT status, invoice_id FROM invoice_claims")) {
      const current = claims.get(id);
      return current ? { rowCount: 1, rows: [{ status: current.status, invoice_id: current.invoice_id }] } : { rowCount: 0, rows: [] };
    }

    // C-19 — active partial credit notes against an invoice. The IN-list is
    // read from the SQL text, so dropping a status from it changes the result.
    if (trimmed.includes("FROM credit_note_claims")) {
      const inList = (trimmed.match(/status IN \(([^)]*)\)/)?.[1] ?? "").split(",").map((x) => x.trim().replace(/'/g, "")).filter(Boolean);
      const byInvoice = /siigo_invoice_id\s*=\s*\$1/.test(trimmed);
      const rows = [...creditNoteClaims.entries()]
        .filter(([, r]) => (!byInvoice || r.siigo_invoice_id === id) && (inList.length === 0 || inList.includes(r.status)))
        .map(([ncId, r]) => ({ provet_credit_note_id: ncId, status: r.status }));
      return { rowCount: rows.length, rows };
    }

    if (sql.includes("INSERT INTO invoice_claims")) {
      const current = claims.get(id);
      // Mirrors the real `ON CONFLICT (consultation_id) DO UPDATE ... WHERE
      // invoice_claims.status = 'annulled'`. If that WHERE fragment is ever
      // removed from the source, this regex stops matching and the fake
      // falls through to the unconditional-overwrite branch below — exactly
      // what real Postgres would do with an unconditional DO UPDATE.
      const conflictGuard = sql.match(/WHERE\s+invoice_claims\.status\s*=\s*'(\w+)'/);
      // Task 8.9 — derived from the SQL text: the column's VALUES slot on insert;
      // on the conflict path only `attempt_by = EXCLUDED.attempt_by` overwrites it.
      const cols = (sql.match(/invoice_claims\s*\(([^)]*)\)/)?.[1] ?? "").split(",").map((c) => c.trim());
      const values = (sql.match(/VALUES\s*\(([^)]*)\)/)?.[1] ?? "").split(",").map((v) => v.trim());
      const slot = values[cols.indexOf("attempt_by")]?.match(/^\$(\d+)$/)?.[1];
      const inserted = slot ? (params[Number(slot) - 1] as string | null) : null;
      const key = params[1] as string;
      const us = nextUs();
      if (!current) {
        claims.set(id, { status: "pending", invoice_id: null, claimed_at: new Date(), last_error: null, attempt_by: inserted, idempotency_key: key, attempt_us: us });
        return { rowCount: 1, rows: [{ attempt_us: us }] };
      }
      if (conflictGuard && current.status !== conflictGuard[1]) {
        return { rowCount: 0, rows: [] };
      }
      // No guard matched (mutant), or guard matched and current satisfies it.
      const attemptBy = /attempt_by = EXCLUDED\.attempt_by/.test(sql) ? inserted : (current.attempt_by ?? null);
      claims.set(id, { status: "pending", invoice_id: null, claimed_at: new Date(), last_error: null, attempt_by: attemptBy, idempotency_key: key, attempt_us: us });
      return { rowCount: 1, rows: [{ attempt_us: us }] };
    }

    if (sql.startsWith("UPDATE invoice_claims")) {
      const current = claims.get(id);
      if (!current) return { rowCount: 0, rows: [] };
      // Same principle for every UPDATE guard: `AND status = 'x'`. Read it
      // from the real query text rather than from which function is calling.
      // M.2b — the annulled arm carries its own status/invoice test (in `fenceRefuses`).
      const ownArm = ANNULLED_ARM.test(sql);
      const guard = sql.match(/AND\s+status\s*=\s*'(\w+)'/);
      if (!ownArm && guard && current.status !== guard[1]) {
        return { rowCount: 0, rows: [] };
      }
      // Task 12.2 — `AND invoice_id = $2` in the WHERE is a guard, not an
      // assignment. SQL `=` against NULL is never true, so a NULL never matches.
      if (!ownArm && /AND\s+invoice_id\s*=\s*\$2/.test(sql) && (current.invoice_id === null || current.invoice_id !== params[1])) {
        return { rowCount: 0, rows: [] };
      }
      if (fenceRefuses(sql, params, current)) return { rowCount: 0, rows: [] };
      // M.3 — the annulment-restore guard: only an `annulling` without a reason.
      if (/AND\s+last_error IS NULL/.test(sql) && current.last_error != null) return { rowCount: 0, rows: [] };
      const setMatch = sql.match(/SET status = '(\w+)'/);
      const updated: FakeRow = { ...current };
      if (setMatch) updated.status = setMatch[1];
      const invoiceSlot = sql.match(/(?:SET|,)\s*invoice_id\s*=\s*\$(\d)/)?.[1];
      if (invoiceSlot) updated.invoice_id = String(params[Number(invoiceSlot) - 1] ?? "");
      const errorSlot = sql.match(/last_error = \$(\d)/)?.[1];
      if (errorSlot) updated.last_error = String(params[Number(errorSlot) - 1] ?? "");
      if (sql.includes("last_error = NULL")) updated.last_error = null;
      if (/attempt_by = \$3/.test(sql)) updated.attempt_by = params[2] as string | null;
      if (/attempt_by = NULL/.test(sql)) updated.attempt_by = null;
      // M.2b — a new annulment attempt gets its own µs, returned like the emission's.
      if (/attempt_started_at = now\(\)/.test(sql)) updated.attempt_us = nextUs();
      claims.set(id, updated);
      if (/AS attempt_us/.test(sql)) return { rowCount: 1, rows: [{ attempt_us: updated.attempt_us }] };
      return { rowCount: 1, rows: sql.includes("RETURNING") ? [{ consultation_id: id }] : [] };
    }

    if (sql.startsWith("DELETE FROM invoice_claims")) {
      const current = claims.get(id);
      if (!current) return { rowCount: 0, rows: [] };
      const neqGuard = sql.match(/AND\s+status\s*<>\s*'(\w+)'/);
      if (neqGuard && current.status === neqGuard[1]) {
        return { rowCount: 0, rows: [] };
      }
      if (/NOT \(status = 'annulling' AND last_error IS NOT NULL\)/.test(sql) && current.status === "annulling" && current.last_error != null) {
        return { rowCount: 0, rows: [] };
      }
      // M.3 — an annulling claim is never deleted (a proven dead annulment goes back to `emitted`).
      if (/AND status <> 'annulling'/.test(sql) && current.status === "annulling") return { rowCount: 0, rows: [] };
      const eqGuard = sql.match(/AND\s+status\s*=\s*'(\w+)'/);
      if ((eqGuard && current.status !== eqGuard[1]) || fenceRefuses(sql, params, current)) return { rowCount: 0, rows: [] };
      claims.delete(id);
      return { rowCount: 1, rows: sql.includes("RETURNING") ? [{ consultation_id: id, status: current.status, invoice_id: current.invoice_id }] : [] };
    }

    if (sql.startsWith("SELECT consultation_id")) {
      if (sql.includes("WHERE consultation_id = $1")) {
        const current = claims.get(id);
        if (!current) return { rowCount: 0, rows: [] };
        return { rowCount: 1, rows: [{ consultation_id: id, ...current }] };
      }
      if (sql.includes("WHERE status <>")) {
        const neqGuard = sql.match(/status\s*<>\s*'(\w+)'/);
        const excluded = neqGuard ? neqGuard[1] : null;
        const rows = [...claims.entries()]
          .filter(([, row]) => row.status !== excluded)
          .sort((a, b) => a[1].claimed_at.getTime() - b[1].claimed_at.getTime())
          .map(([cid, row]) => ({ consultation_id: cid, ...row }));
        return { rowCount: rows.length, rows };
      }
    }

    throw new Error(`Unexpected SQL in test: ${sql}`);
  });

  return { queryMock, claims, seed, creditNoteClaims, releaseMock, paymentModes };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({ query: queryMock, connect: async () => ({ query: queryMock, release: releaseMock }) }),
}));

import {
  acquireInvoiceClaim,
  acquireAnnulmentClaim,
  releaseAnnulmentClaim,
  markClaimEmitted,
  markClaimUnknown,
  releaseInvoiceClaim,
  markClaimAnnulled,
  closeAnnulmentClaim,
  markAnnulmentUnconfirmed,
  creditNoteVoidsInvoice,
  listOpenClaims,
  releaseClaimAsAdmin,
  getInvoiceClaim,
  claimConflictMessage,
  annulmentConflictMessage,
  ConsultationAlreadyClaimedError,
  AnnulmentNotAllowedError,
  AnnulmentBlockedByCreditNoteError,
  AnnulmentInvoiceMismatchError,
  type EmissionAttempt,
  type InvoiceClaim,
  type InvoiceClaimStatus,
} from "@/services/invoiceClaims";
import { CreditModeInvoiceError } from "@/services/creditModeBlock";

const ID = "provet-consult-h19";

beforeEach(() => {
  claims.clear();
  creditNoteClaims.clear();
  paymentModes.clear();
  queryMock.mockClear();
  releaseMock.mockClear();
});

describe("acquireInvoiceClaim", () => {
  it("sends the conditional upsert with the annulled-only WHERE guard", async () => {
    await acquireInvoiceClaim(ID, "IDEM-1", null);
    const [sql] = queryMock.mock.calls[0];
    expect(sql).toContain("ON CONFLICT (consultation_id) DO UPDATE");
    expect(sql).toContain("WHERE invoice_claims.status = 'annulled'");
  });

  it("succeeds on a fresh consultation with no prior claim", async () => {
    await expect(acquireInvoiceClaim(ID, "IDEM-1", null)).resolves.toMatchObject({ consultationId: ID, idempotencyKey: "IDEM-1" });
    expect(claims.get(ID)?.status).toBe("pending");
  });

  it.each(["pending", "emitted", "unknown", "annulling"] as const)(
    "refuses to steal a claim currently '%s'",
    async (status) => {
      seed(ID, { status });
      await expect(acquireInvoiceClaim(ID, "IDEM-2", null)).rejects.toBeInstanceOf(ConsultationAlreadyClaimedError);
      // The losing device must not have overwritten the row it lost the race for.
      expect(claims.get(ID)?.status).toBe(status);
    },
  );

  it("re-claims a consultation whose previous invoice was annulled", async () => {
    seed(ID, { status: "annulled", invoice_id: "INV-OLD" });
    await expect(acquireInvoiceClaim(ID, "IDEM-3", null)).resolves.toMatchObject({ consultationId: ID, idempotencyKey: "IDEM-3" });
    const row = claims.get(ID);
    expect(row?.status).toBe("pending");
    expect(row?.invoice_id).toBeNull();
  });

  // Task 6.5 — a re-claim is a new attempt for the reconciler (§8.2-B).
  it("the re-claim starts a new attempt: attempt_started_at with claimed_at, reconciliation evidence wiped", async () => {
    await acquireInvoiceClaim(ID, "IDEM-1", null);
    const [sql] = queryMock.mock.calls[0];
    const doUpdate = String(sql).slice(String(sql).indexOf("DO UPDATE"));
    expect(doUpdate).toContain("claimed_at = now()");
    expect(doUpdate).toContain("attempt_started_at = now()");
    expect(doUpdate).toContain("reconcile_checked_at = NULL");
    expect(doUpdate).toContain("reconcile_absent_count = 0");
    expect(doUpdate).toContain("reconcile_first_absent_at = NULL");
  });

  it("carries the losing claim on ConsultationAlreadyClaimedError for the 409 message", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    try {
      await acquireInvoiceClaim(ID, "IDEM-4", null);
      expect.unreachable("expected acquireInvoiceClaim to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(ConsultationAlreadyClaimedError);
      const claimErr = err as ConsultationAlreadyClaimedError;
      expect(claimErr.consultationId).toBe(ID);
      expect(claimErr.claim?.status).toBe("emitted");
      expect(claimErr.claim?.invoiceId).toBe("INV-1");
    }
  });
});

describe("acquireAnnulmentClaim", () => {
  it("sends the UPDATE with the emitted-only WHERE guard", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await acquireAnnulmentClaim(ID, "INV-1", null);
    const [sql] = queryMock.mock.calls.find(([q]) => String(q).includes("UPDATE invoice_claims"))!;
    expect(sql).toContain("SET status = 'annulling'");
    expect(sql).toContain("AND status = 'emitted'");
  });

  // Task 6.5 — the annulment's start is its own (not claimed_at = the emission).
  it("starts a new attempt in the same UPDATE: attempt_started_at = now(), evidence wiped, claimed_at untouched", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await acquireAnnulmentClaim(ID, "INV-1", null);
    const [sql] = queryMock.mock.calls.find(([q]) => String(q).includes("UPDATE invoice_claims"))!;
    expect(sql).toContain("attempt_started_at = now()");
    expect(sql).toContain("reconcile_checked_at = NULL");
    expect(sql).toContain("reconcile_absent_count = 0");
    expect(sql).toContain("reconcile_first_absent_at = NULL");
    expect(sql).not.toContain("claimed_at");
    expect(queryMock.mock.calls.filter(([q]) => String(q).startsWith("UPDATE"))).toHaveLength(1);
  });

  // C-19 — shared mutex with the partial credit-note flow.
  it("takes the invoice_claims row lock (FOR UPDATE) inside a transaction BEFORE the UPDATE", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await acquireAnnulmentClaim(ID, "INV-1", null);
    const sqls = queryMock.mock.calls.map(([q]) => String(q).trim());
    const lockAt = sqls.findIndex((q) => /^SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = \$1 FOR UPDATE$/.test(q));
    const updateAt = sqls.findIndex((q) => q.startsWith("UPDATE invoice_claims"));
    expect(sqls[0]).toBe("BEGIN");
    expect(lockAt).toBe(1);
    expect(updateAt).toBeGreaterThan(lockAt);
    expect(sqls.at(-1)).toBe("COMMIT");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it.each(["pending", "resolved", "unknown"])(
    "refuses a full annulment while a '%s' partial credit note exists against the same invoice — it would credit more than was invoiced",
    async (ncStatus) => {
      seed(ID, { status: "emitted", invoice_id: "INV-1" });
      creditNoteClaims.set("NC-60", { siigo_invoice_id: "INV-1", status: ncStatus });
      const err = await acquireAnnulmentClaim(ID, "INV-1", null).catch((e) => e);
      expect(err).toBeInstanceOf(AnnulmentBlockedByCreditNoteError);
      expect(err).toBeInstanceOf(AnnulmentNotAllowedError);
      expect((err as Error).message).toMatch(/NC-60/);
      expect(claims.get(ID)?.status).toBe("emitted");
      expect(queryMock.mock.calls.map(([q]) => String(q).trim())).toContain("ROLLBACK");
      expect(releaseMock).toHaveBeenCalledTimes(1);
    },
  );

  it("an annulled partial credit note, or one against ANOTHER invoice, does not block", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    creditNoteClaims.set("NC-61", { siigo_invoice_id: "INV-1", status: "annulled" });
    creditNoteClaims.set("NC-62", { siigo_invoice_id: "INV-OLD", status: "resolved" });
    await expect(acquireAnnulmentClaim(ID, "INV-1", null)).resolves.toEqual({ consultationId: ID, attemptStartedUs: expect.any(String) });
    expect(claims.get(ID)?.status).toBe("annulling");
  });

  it("transitions emitted -> annulling", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await expect(acquireAnnulmentClaim(ID, "INV-1", null)).resolves.toEqual({ consultationId: ID, attemptStartedUs: expect.any(String) });
    expect(claims.get(ID)?.status).toBe("annulling");
  });

  it.each(["pending", "unknown", "annulling", "annulled"] as const)(
    "refuses to start an annulment when the claim is '%s'",
    async (status) => {
      seed(ID, { status });
      await expect(acquireAnnulmentClaim(ID, "INV-1", null)).rejects.toBeInstanceOf(AnnulmentNotAllowedError);
      expect(claims.get(ID)?.status).toBe(status);
    },
  );

  it("refuses when there is no claim at all", async () => {
    await expect(acquireAnnulmentClaim(ID, "INV-1", null)).rejects.toBeInstanceOf(AnnulmentNotAllowedError);
  });

  // Task 12.2 (D1) — the claim is bound to the invoice being credited.
  it("binds the invoice in the SAME UPDATE statement (no read-then-decide)", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await acquireAnnulmentClaim(ID, "INV-1", null);
    const [sql, params] = queryMock.mock.calls.find(([q]) => String(q).includes("UPDATE invoice_claims"))!;
    expect(sql).toMatch(/WHERE consultation_id = \$1 AND status = 'emitted' AND invoice_id = \$2/);
    expect(params).toEqual([ID, "INV-1", null]);
  });

  it("refuses with AnnulmentInvoiceMismatchError when the invoice is not the one this consultation's claim emitted", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-A" });
    const err = await acquireAnnulmentClaim(ID, "INV-B", null).catch((e) => e);
    expect(err).toBeInstanceOf(AnnulmentInvoiceMismatchError);
    expect(err).toBeInstanceOf(AnnulmentNotAllowedError);
    expect((err as AnnulmentInvoiceMismatchError).claim?.invoiceId).toBe("INV-A");
    expect(claims.get(ID)).toMatchObject({ status: "emitted", invoice_id: "INV-A" });
    expect(queryMock.mock.calls.map(([q]) => String(q).trim())).toContain("ROLLBACK");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("audit 2026-11-04 — a ROLLBACK that fails discards the client instead of returning it to the pool mid-transaction", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-A" });
    const original = queryMock.getMockImplementation()!;
    queryMock.mockImplementation(async (...args: Parameters<typeof original>) => {
      if (String(args[0]).trim() === "ROLLBACK") throw new Error("Connection terminated unexpectedly");
      return original(...args);
    });
    try {
      await expect(acquireAnnulmentClaim(ID, "INV-B", null)).rejects.toBeInstanceOf(AnnulmentInvoiceMismatchError);
    } finally {
      queryMock.mockImplementation(original);
    }
    expect(releaseMock).toHaveBeenCalledTimes(1);
    expect(releaseMock).toHaveBeenCalledWith(true);
  });

  it("a ROLLBACK that succeeds returns the client to the pool as usual", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-A" });
    await expect(acquireAnnulmentClaim(ID, "INV-B", null)).rejects.toBeInstanceOf(AnnulmentInvoiceMismatchError);
    expect(releaseMock).toHaveBeenCalledWith(undefined);
  });

  it("a mismatch wins over the partial-credit-note check (that check is about the claim's own invoice)", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-A" });
    creditNoteClaims.set("NC-60", { siigo_invoice_id: "INV-A", status: "resolved" });
    await expect(acquireAnnulmentClaim(ID, "INV-B", null)).rejects.toBeInstanceOf(AnnulmentInvoiceMismatchError);
    expect(queryMock.mock.calls.some(([q]) => String(q).includes("FROM credit_note_claims"))).toBe(false);
  });

  it("the UPDATE guard alone still refuses a mismatch (defence in depth behind the early check)", async () => {
    // Lock reports INV-B (passes the early check); the row really holds INV-A.
    seed(ID, { status: "emitted", invoice_id: "INV-A" });
    queryMock.mockImplementationOnce(async () => ({ rowCount: 0, rows: [] })); // BEGIN
    queryMock.mockImplementationOnce(async () => ({ rowCount: 1, rows: [{ status: "emitted", invoice_id: "INV-B" }] }));
    await expect(acquireAnnulmentClaim(ID, "INV-B", null)).rejects.toBeInstanceOf(AnnulmentNotAllowedError);
    expect(claims.get(ID)?.status).toBe("emitted");
  });

  it("an emitted claim without an invoice id never matches — fails closed", async () => {
    seed(ID, { status: "emitted", invoice_id: null });
    await expect(acquireAnnulmentClaim(ID, "INV-1", null)).rejects.toBeInstanceOf(AnnulmentInvoiceMismatchError);
    expect(claims.get(ID)?.status).toBe("emitted");
  });

  it("a non-emitted claim keeps the plain AnnulmentNotAllowedError even when the invoice also differs", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-A" });
    const err = await acquireAnnulmentClaim(ID, "INV-B", null).catch((e) => e);
    expect(err).toBeInstanceOf(AnnulmentNotAllowedError);
    expect(err).not.toBeInstanceOf(AnnulmentInvoiceMismatchError);
  });
});

describe("releaseAnnulmentClaim", () => {
  // M.2b — fenced on the attempt `acquireAnnulmentClaim` returned.
  const own = { consultationId: ID, attemptStartedUs: "us-1" };

  it("sends the UPDATE with the annulling-only WHERE guard and the attempt's µs", async () => {
    seed(ID, { status: "annulling", attempt_us: "us-1" });
    await expect(releaseAnnulmentClaim(own)).resolves.toBe(true);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain("SET status = 'emitted'");
    expect(sql).toContain("AND status = 'annulling'");
    expect(sql).toMatch(/consultation_id = \$1 AND \(extract\(epoch FROM attempt_started_at\) \* 1000000\)::bigint = \$2::bigint/);
    expect(params).toEqual([ID, "us-1"]);
  });

  it("reverts annulling -> emitted, leaving the existing invoice untouched", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1", attempt_us: "us-1" });
    await releaseAnnulmentClaim(own);
    const row = claims.get(ID);
    expect(row?.status).toBe("emitted");
    expect(row?.invoice_id).toBe("INV-1");
  });

  it("is a no-op when the claim is not 'annulling'", async () => {
    seed(ID, { status: "pending", attempt_us: "us-1" });
    await expect(releaseAnnulmentClaim(own)).resolves.toBe(false);
    expect(claims.get(ID)?.status).toBe("pending");
  });

  it("M.2b — never reverts another attempt's annulling (an admin released this one mid-flight)", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-2", attempt_us: "us-2" });
    await expect(releaseAnnulmentClaim(own)).resolves.toBe(false);
    expect(claims.get(ID)).toMatchObject({ status: "annulling", invoice_id: "INV-2" });
  });
});

// M.2a (§16.3-A) — every post-Siigo write of an emission is fenced on the attempt that `acquireInvoiceClaim` returned.
describe("emission attempt fence (M.2a)", () => {
  it("acquireInvoiceClaim returns the identity Postgres stored: key + attempt_started_at in µs", async () => {
    const attempt = await acquireInvoiceClaim(ID, "IDEM-1", null);
    expect(attempt).toEqual({ consultationId: ID, idempotencyKey: "IDEM-1", attemptStartedUs: claims.get(ID)?.attempt_us });
    expect(String(queryMock.mock.calls[0][0])).toContain("RETURNING (extract(epoch FROM attempt_started_at) * 1000000)::bigint::text AS attempt_us");
  });

  it.each([
    ["markClaimEmitted", (a: EmissionAttempt) => markClaimEmitted(a, "INV-99")],
    ["markClaimUnknown", (a: EmissionAttempt) => markClaimUnknown(a, "timeout")],
    ["releaseInvoiceClaim", (a: EmissionAttempt) => releaseInvoiceClaim(a)],
  ] as const)("%s sends the fence: key + µs + its status condition, with the attempt's own values", async (_name, write) => {
    const attempt = await acquireInvoiceClaim(ID, "IDEM-1", null);
    queryMock.mockClear();
    await write(attempt);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain(
      "consultation_id = $1 AND idempotency_key = $2 AND (extract(epoch FROM attempt_started_at) * 1000000)::bigint = $3::bigint AND",
    );
    expect(sql).toMatch(/\$3::bigint AND (status = 'pending'|\(status = 'pending' OR \(status = 'emitted' AND invoice_id = \$4\)\))/);
    expect((params as unknown[]).slice(0, 3)).toEqual([ID, "IDEM-1", attempt.attemptStartedUs]);
  });

  it("markClaimEmitted pins this attempt's pending claim to the invoice", async () => {
    const attempt = await acquireInvoiceClaim(ID, "IDEM-1", null);
    await expect(markClaimEmitted(attempt, "INV-99")).resolves.toBe(true);
    expect(claims.get(ID)).toMatchObject({ status: "emitted", invoice_id: "INV-99", last_error: null });
  });

  it("markClaimUnknown moves this attempt's claim to unknown and truncates last_error to 500 chars", async () => {
    const attempt = await acquireInvoiceClaim(ID, "IDEM-1", null);
    await expect(markClaimUnknown(attempt, "x".repeat(600))).resolves.toBe(true);
    expect(claims.get(ID)?.status).toBe("unknown");
    expect(claims.get(ID)?.last_error).toHaveLength(500);
  });

  it("releaseInvoiceClaim deletes this attempt's pending claim", async () => {
    const attempt = await acquireInvoiceClaim(ID, "IDEM-1", null);
    await expect(releaseInvoiceClaim(attempt)).resolves.toBe(true);
    expect(claims.has(ID)).toBe(false);
  });

  /** E8: admin released A mid-flight and B took the consultation, with a new key or with A's own (§H M.1-1). */
  async function takenOverBy(keyB: string): Promise<{ a: EmissionAttempt; b: EmissionAttempt }> {
    const a = await acquireInvoiceClaim(ID, "IDEM-A", null);
    await releaseClaimAsAdmin(ID);
    const b = await acquireInvoiceClaim(ID, keyB, null);
    return { a, b };
  }

  describe.each(["IDEM-B", "IDEM-A"])("another request took the claim (key %s)", (keyB) => {
    it("A's late markClaimEmitted misses and leaves B's claim as it was", async () => {
      const { a } = await takenOverBy(keyB);
      const before = { ...claims.get(ID) };
      await expect(markClaimEmitted(a, "INV-A")).resolves.toBe(false);
      expect(claims.get(ID)).toEqual(before);
    });

    it("A's late markClaimUnknown misses; A's late release does not delete B's claim", async () => {
      const { a } = await takenOverBy(keyB);
      await expect(markClaimUnknown(a, "timeout de A")).resolves.toBe(false);
      await expect(releaseInvoiceClaim(a)).resolves.toBe(false);
      expect(claims.get(ID)).toMatchObject({ status: "pending", idempotency_key: keyB, invoice_id: null });
    });
  });

  it.each(["emitted", "unknown", "annulling", "annulled"] as const)("no write touches a claim that is no longer pending (%s)", async (status) => {
    const attempt = await acquireInvoiceClaim(ID, "IDEM-1", null);
    claims.set(ID, { ...claims.get(ID)!, status, invoice_id: "INV-1" });
    await expect(markClaimEmitted(attempt, "INV-2")).resolves.toBe(false);
    await expect(markClaimUnknown(attempt, "x")).resolves.toBe(false);
    await expect(releaseInvoiceClaim(attempt)).resolves.toBe(false);
    expect(claims.get(ID)).toMatchObject({ status, invoice_id: "INV-1" });
  });

  it("markClaimEmitted is idempotent for its own attempt: the same invoice matches again, another invoice does not", async () => {
    const attempt = await acquireInvoiceClaim(ID, "IDEM-1", null);
    await expect(markClaimEmitted(attempt, "INV-1")).resolves.toBe(true);
    await expect(markClaimEmitted(attempt, "INV-1")).resolves.toBe(true);
    await expect(markClaimEmitted(attempt, "INV-2")).resolves.toBe(false);
    expect(claims.get(ID)).toMatchObject({ status: "emitted", invoice_id: "INV-1" });
  });

  it("nothing to write → false, no throw", async () => {
    const ghost = { consultationId: ID, idempotencyKey: "IDEM-1", attemptStartedUs: "1" };
    await expect(markClaimEmitted(ghost, "INV-1")).resolves.toBe(false);
    await expect(releaseInvoiceClaim(ghost)).resolves.toBe(false);
  });
});

describe("markClaimAnnulled", () => {
  it("sends the UPDATE with the annulling-only WHERE guard", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1" });
    await markClaimAnnulled(ID, "NC-1");
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain("SET status = 'annulled'");
    expect(sql).toContain("AND status = 'annulling'");
    expect(params).toEqual([ID, "NC-1"]);
  });

  it("transitions annulling -> annulled and stores the credit note id", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1" });
    await markClaimAnnulled(ID, "NC-1");
    const row = claims.get(ID);
    expect(row?.status).toBe("annulled");
    expect(row?.invoice_id).toBe("NC-1");
  });

  it("is a no-op when the claim is not 'annulling'", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await markClaimAnnulled(ID, "NC-1");
    const row = claims.get(ID);
    expect(row?.status).toBe("emitted");
    expect(row?.invoice_id).toBe("INV-1");
  });
});

// M.2b (§16.3-A) — the route closes its annulment fenced on the attempt; a bare id (DIAN pass, reconciler) stays unfenced.
describe("annulment attempt fence (M.2b)", () => {
  const own = { consultationId: ID, attemptStartedUs: "us-1" };
  const accepted = { creditNoteId: "NC-1", invoiceId: "INV-1", creditNoteStatus: "Accepted" };

  it("acquireAnnulmentClaim returns the new attempt_started_at in µs, computed by Postgres", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1", attempt_us: "us-old" });
    const attempt = await acquireAnnulmentClaim(ID, "INV-1", null);
    expect(attempt).toEqual({ consultationId: ID, attemptStartedUs: claims.get(ID)?.attempt_us });
    expect(attempt.attemptStartedUs).not.toBe("us-old");
    const [sql] = queryMock.mock.calls.find(([q]) => String(q).includes("UPDATE invoice_claims"))!;
    expect(sql).toMatch(/RETURNING \(extract\(epoch FROM attempt_started_at\) \* 1000000\)::bigint::text AS attempt_us/);
  });

  it("an Accepted close is fenced on the µs and idempotent for the attempt itself", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1", attempt_us: "us-1" });
    await expect(closeAnnulmentClaim(own, accepted)).resolves.toBe(true);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toMatch(/::bigint = \$3::bigint AND \(status = 'annulling' OR \(status = 'annulled' AND invoice_id = \$2\)\)/);
    expect(params).toEqual([ID, "NC-1", "us-1"]);
    await expect(closeAnnulmentClaim(own, accepted)).resolves.toBe(true);
    await expect(closeAnnulmentClaim(own, { ...accepted, creditNoteId: "NC-OTRA" })).resolves.toBe(false);
    expect(claims.get(ID)).toMatchObject({ status: "annulled", invoice_id: "NC-1" });
  });

  it("another attempt's annulling is neither closed nor given a reason", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-2", attempt_us: "us-2" });
    await expect(closeAnnulmentClaim(own, accepted)).resolves.toBe(false);
    await expect(closeAnnulmentClaim(own, { ...accepted, creditNoteStatus: "Rejected" })).resolves.toBe(false);
    expect(claims.get(ID)).toMatchObject({ status: "annulling", invoice_id: "INV-2", last_error: null });
  });

  it("an unaccepted close on its own attempt keeps it annulling with the reason, µs as the last parameter", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1", attempt_us: "us-1" });
    await expect(closeAnnulmentClaim(own, { ...accepted, creditNoteStatus: "Rejected" })).resolves.toBe(true);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toMatch(/::bigint = \$3::bigint AND status = 'annulling'/);
    expect(params?.[2]).toBe("us-1");
    expect(claims.get(ID)).toMatchObject({ status: "annulling", last_error: expect.stringContaining("NC-1") });
  });

  it("a bare consultation id sends no µs clause", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1", attempt_us: "us-9" });
    await expect(closeAnnulmentClaim(ID, accepted)).resolves.toBe(true);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).not.toContain("attempt_started_at");
    expect(params).toEqual([ID, "NC-1"]);
  });
});

/**
 * Task 4.9 — a credit note the DIAN did not accept must not free the
 * consultation: its invoice is still alive at the DIAN, so re-billing it would
 * declare the same sale twice.
 */
describe("closeAnnulmentClaim (task 4.9)", () => {
  it.each([
    ["Accepted", true],
    ["Rejected", false],
    ["Draft", false],
    [undefined, false],
    ["", false],
    ["accepted", false],
    ["Annulled", false],
  ] as const)("creditNoteVoidsInvoice(%s) → %s: only an Accepted credit note voids the invoice", (status, voids) => {
    expect(creditNoteVoidsInvoice(status)).toBe(voids);
  });

  it("Accepted → annulled, pinned to the credit note (re-billable)", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1" });
    await expect(closeAnnulmentClaim(ID, { creditNoteId: "NC-1", invoiceId: "INV-1", creditNoteStatus: "Accepted" })).resolves.toBe(true);
    expect(claims.get(ID)).toMatchObject({ status: "annulled", invoice_id: "NC-1", last_error: null });
  });

  it("Rejected → stays annulling on the ORIGINAL invoice, last_error names the credit note and what to do", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1" });
    await expect(closeAnnulmentClaim(ID, { creditNoteId: "NC-9", invoiceId: "INV-1", creditNoteStatus: "Rejected" })).resolves.toBe(true);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).not.toContain("SET status");
    expect(sql).not.toMatch(/invoice_id\s*=\s*\$/);
    expect(sql).toContain("AND status = 'annulling'");
    expect(params?.[0]).toBe(ID);
    const row = claims.get(ID)!;
    expect(row).toMatchObject({ status: "annulling", invoice_id: "INV-1" });
    expect(row.last_error).toContain("La DIAN rechazó la nota crédito NC-9");
    expect(row.last_error).toContain("la factura INV-1 sigue vigente");
    expect(row.last_error).toContain("Corríjala y reenvíela en Siigo Nube");
    expect(row.last_error).toMatch(/No la anule otra vez desde la app/);
  });

  it.each([
    ["Draft", "estado: Draft o sin estado de la DIAN"],
    [undefined, "estado: sin estado"],
    ["Pending", "estado: Pending"],
  ] as const)("status %s (absent / not Accepted) → stays annulling, the reason says the DIAN did not confirm it", async (status, shown) => {
    seed(ID, { status: "annulling", invoice_id: "INV-1" });
    await closeAnnulmentClaim(ID, { creditNoteId: "NC-2", invoiceId: "INV-1", creditNoteStatus: status });
    const row = claims.get(ID)!;
    expect(row).toMatchObject({ status: "annulling", invoice_id: "INV-1" });
    expect(row.last_error).toContain("no confirmó que la DIAN aceptara la nota crédito NC-2");
    expect(row.last_error).toContain(shown);
    expect(row.last_error).not.toContain("rechazó");
  });

  it("an absurdly long status still fits last_error (≤ 500 chars)", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1" });
    await closeAnnulmentClaim(ID, { creditNoteId: "NC-3", invoiceId: "INV-1", creditNoteStatus: "X".repeat(2000) });
    expect(claims.get(ID)!.last_error!.length).toBeLessThanOrEqual(500);
  });

  it.each(["emitted", "annulled", "pending", "unknown"] as const)("is a no-op on a '%s' claim (annulling-only guard)", async (status) => {
    seed(ID, { status, invoice_id: "INV-1" });
    await expect(closeAnnulmentClaim(ID, { creditNoteId: "NC-4", invoiceId: "INV-1", creditNoteStatus: "Rejected" })).resolves.toBe(false);
    expect(claims.get(ID)).toMatchObject({ status, invoice_id: "INV-1", last_error: null });
  });

  it("after a Rejected credit note: re-emission and a second annulment are both refused with the reason; the admin list shows it", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-1" });
    await closeAnnulmentClaim(ID, { creditNoteId: "NC-9", invoiceId: "INV-1", creditNoteStatus: "Rejected" });

    const emission = await acquireInvoiceClaim(ID, "IDEM-RETRY", null).catch((e: unknown) => e);
    expect(emission).toBeInstanceOf(ConsultationAlreadyClaimedError);
    const emissionMsg = claimConflictMessage((emission as ConsultationAlreadyClaimedError).claim);
    expect(emissionMsg).toContain("La DIAN rechazó la nota crédito NC-9");
    expect(emissionMsg).toContain("No se emitió una segunda factura");

    const annulment = await acquireAnnulmentClaim(ID, "INV-1", null).catch((e: unknown) => e);
    expect(annulment).toBeInstanceOf(AnnulmentNotAllowedError);
    expect(annulmentConflictMessage((annulment as AnnulmentNotAllowedError).claim)).toContain("Corríjala y reenvíela en Siigo Nube");

    expect(claims.get(ID)).toMatchObject({ status: "annulling", invoice_id: "INV-1" });
    const open = await listOpenClaims();
    expect(open.find((c) => c.consultationId === ID)?.lastError).toContain("NC-9");
  });
});

describe("listOpenClaims", () => {
  it("sends the emitted-exclusion WHERE guard", async () => {
    await listOpenClaims();
    const [sql] = queryMock.mock.calls[0];
    expect(sql).toContain("WHERE status <> 'emitted'");
  });

  it("excludes 'emitted' claims and orders the rest oldest-first", async () => {
    seed("c-emitted", { status: "emitted", claimed_at: new Date("2026-09-01T00:00:00Z") });
    seed("c-newer-pending", { status: "pending", claimed_at: new Date("2026-09-03T00:00:00Z") });
    seed("c-older-unknown", { status: "unknown", claimed_at: new Date("2026-09-02T00:00:00Z") });

    const open = await listOpenClaims();

    expect(open.map((c) => c.consultationId)).toEqual(["c-older-unknown", "c-newer-pending"]);
  });
});

describe("releaseClaimAsAdmin", () => {
  it("sends the emitted-exclusion WHERE guard on the DELETE", async () => {
    seed(ID, { status: "pending" });
    await releaseClaimAsAdmin(ID);
    const [sql] = queryMock.mock.calls[0];
    expect(sql).toContain("AND status <> 'emitted'");
  });

  it("releases a stuck 'pending' or 'unknown' claim", async () => {
    seed(ID, { status: "pending" });
    await expect(releaseClaimAsAdmin(ID)).resolves.toEqual({ outcome: "released", previous: { status: "pending", invoiceId: null } });
    expect(claims.has(ID)).toBe(false);
  });

  it("task 3.5 — returns the state and invoice id the deleted row held, read by the DELETE itself", async () => {
    seed(ID, { status: "unknown", invoice_id: "INV-7", last_error: null });
    await expect(releaseClaimAsAdmin(ID)).resolves.toEqual({ outcome: "released", previous: { status: "unknown", invoiceId: "INV-7" } });
    expect(queryMock.mock.calls[0][0]).toContain("RETURNING status, invoice_id");
    expect(queryMock).toHaveBeenCalledTimes(1); // no read before or after: the RETURNING is the state that was deleted
  });

  it("refuses to release an 'emitted' claim — the one state that must stay protected", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await expect(releaseClaimAsAdmin(ID)).resolves.toEqual({ outcome: "refused_emitted" });
    expect(claims.get(ID)?.status).toBe("emitted");
  });

  it("reports 'not_found' when there is no claim for that consultation", async () => {
    await expect(releaseClaimAsAdmin(ID)).resolves.toEqual({ outcome: "not_found" });
  });

  it("task 11.9b — sends the unconfirmed-annulment exclusion on the DELETE", async () => {
    seed(ID, { status: "pending" });
    await releaseClaimAsAdmin(ID);
    expect(queryMock.mock.calls[0][0]).toContain("AND NOT (status = 'annulling' AND last_error IS NOT NULL)");
  });

  it("task 11.9b — refuses an `annulling` whose credit note Siigo returned unaccepted, without deleting it", async () => {
    seed(ID, { status: "annulling", invoice_id: "INV-7" });
    await markAnnulmentUnconfirmed(ID, "NC-1", "INV-7", "Rejected");
    await expect(releaseClaimAsAdmin(ID)).resolves.toEqual({ outcome: "refused_unconfirmed" });
    expect(claims.get(ID)).toMatchObject({ status: "annulling", invoice_id: "INV-7" });
  });

  it("M.3 — an `annulling` without a reason (a dead attempt) goes back to `emitted`, never deleted (the invoice is alive)", async () => {
    // The fake cannot model the reconciler's proof (`ABSENT_PROVEN`): claimsConcurrency.pg covers it on Postgres.
    seed(ID, { status: "annulling", invoice_id: "INV-7", last_error: null });
    await expect(releaseClaimAsAdmin(ID)).resolves.toMatchObject({ outcome: "released", restoredToEmitted: true });
    expect(claims.get(ID)).toMatchObject({ status: "emitted", invoice_id: "INV-7" });
    expect(queryMock.mock.calls[1][0]).toMatch(/^UPDATE invoice_claims[\s\S]*SET status = 'emitted'[\s\S]*AND status = 'annulling' AND last_error IS NULL/);
  });
});

describe("getInvoiceClaim", () => {
  it("returns null when no claim exists", async () => {
    await expect(getInvoiceClaim(ID)).resolves.toBeNull();
  });

  it("maps a stored row to InvoiceClaim", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    const claim = await getInvoiceClaim(ID);
    expect(claim).toMatchObject({ consultationId: ID, status: "emitted", invoiceId: "INV-1" });
  });

  it("coerces a string claimed_at into a Date (raw pg driver edge case)", async () => {
    queryMock.mockResolvedValueOnce({
      rowCount: 1,
      rows: [
        {
          consultation_id: ID,
          status: "pending",
          invoice_id: null,
          // Real pg driver hands back a Date for timestamptz; this simulates
          // the defensive string branch in `rowToClaim` that guards against it.
          claimed_at: "2026-09-05T10:00:00.000Z" as unknown as Date,
          last_error: null,
        },
      ],
    });
    const claim = await getInvoiceClaim(ID);
    expect(claim?.claimedAt).toBeInstanceOf(Date);
    expect(claim?.claimedAt.toISOString()).toBe("2026-09-05T10:00:00.000Z");
  });
});

describe("claimConflictMessage", () => {
  it("gives a generic message when there is no claim to explain", () => {
    expect(claimConflictMessage(null)).toMatch(/otro dispositivo/i);
  });

  const base: Omit<InvoiceClaim, "status"> = {
    consultationId: ID,
    invoiceId: null,
    claimedAt: new Date(),
    lastError: null,
  };

  it("names the invoice number when 'emitted' and known", () => {
    const msg = claimConflictMessage({ ...base, status: "emitted", invoiceId: "INV-42" });
    expect(msg).toContain("INV-42");
  });

  it("falls back to a generic 'emitted' message when the invoice id is unknown", () => {
    const msg = claimConflictMessage({ ...base, status: "emitted", invoiceId: null });
    expect(msg).not.toContain("INV");
    expect(msg).toMatch(/ya fue facturada/i);
  });

  it("tells staff to verify in Siigo for 'unknown'", () => {
    expect(claimConflictMessage({ ...base, status: "unknown" })).toMatch(/Siigo/);
  });

  it("says the consultation can be rebilled for 'annulled'", () => {
    expect(claimConflictMessage({ ...base, status: "annulled" })).toMatch(/anulada/i);
  });

  it("says another device is annulling for 'annulling'", () => {
    expect(claimConflictMessage({ ...base, status: "annulling" })).toMatch(/anulación.*curso/i);
  });

  it("task 4.9: an 'annulling' claim carrying a reason (credit note not accepted) explains THAT, not 'another device'", () => {
    const msg = claimConflictMessage({ ...base, status: "annulling", lastError: "La DIAN rechazó la nota crédito NC-9." });
    expect(msg).toContain("La DIAN rechazó la nota crédito NC-9.");
    expect(msg).not.toMatch(/otro dispositivo/);
  });

  it("gives the in-progress message for 'pending'", () => {
    expect(claimConflictMessage({ ...base, status: "pending" })).toMatch(/está emitiendo/i);
  });

  it("falls back to the pending message for an unrecognized status (corrupt row)", () => {
    const corrupt = { ...base, status: "not-a-real-status" as InvoiceClaimStatus };
    expect(claimConflictMessage(corrupt)).toBe(claimConflictMessage({ ...base, status: "pending" }));
  });
});

describe("annulmentConflictMessage", () => {
  it("says there is no invoice to annul when there is no claim", () => {
    expect(annulmentConflictMessage(null)).toMatch(/no tiene una factura emitida/i);
  });

  const base: Omit<InvoiceClaim, "status"> = {
    consultationId: ID,
    invoiceId: "INV-1",
    claimedAt: new Date(),
    lastError: null,
  };

  it("says another annulment is already in progress for 'annulling'", () => {
    expect(annulmentConflictMessage({ ...base, status: "annulling" })).toMatch(/ya hay una anulación/i);
  });

  it("task 4.9: an empty last_error falls back to the in-progress message (same rule as claimConflictMessage)", () => {
    expect(annulmentConflictMessage({ ...base, status: "annulling", lastError: "" })).toMatch(/ya hay una anulación/i);
  });

  it("task 4.9: an 'annulling' claim carrying a reason returns that reason verbatim", () => {
    expect(annulmentConflictMessage({ ...base, status: "annulling", lastError: "La DIAN rechazó la nota crédito NC-9." })).toBe(
      "La DIAN rechazó la nota crédito NC-9.",
    );
  });

  it("says it was already annulled for 'annulled'", () => {
    expect(annulmentConflictMessage({ ...base, status: "annulled" })).toMatch(/ya fue anulada/i);
  });

  it("says to wait for the emission for 'pending'", () => {
    expect(annulmentConflictMessage({ ...base, status: "pending" })).toMatch(/emisión en curso/i);
  });

  it("points to the admin panel for 'unknown'", () => {
    expect(annulmentConflictMessage({ ...base, status: "unknown" })).toMatch(/Emisiones Bloqueadas/i);
  });

  it("gives the generic default message for 'emitted' (unreachable in practice)", () => {
    expect(annulmentConflictMessage({ ...base, status: "emitted" })).toMatch(/No se pudo iniciar/i);
  });

  it("falls back to the same default message for an unrecognized status (corrupt row)", () => {
    const corrupt = { ...base, status: "not-a-real-status" as InvoiceClaimStatus };
    expect(annulmentConflictMessage(corrupt)).toBe(annulmentConflictMessage({ ...base, status: "emitted" }));
  });
});

describe("task 8.9 — attempt_by", () => {
  const STAFF_A = "11111111-1111-4111-8111-111111111111";
  const STAFF_B = "22222222-2222-4222-8222-222222222222";

  it("acquireInvoiceClaim writes it in the same upsert that takes the claim, as $3", async () => {
    await acquireInvoiceClaim(ID, "IDEM-1", STAFF_A);
    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toMatch(/\(consultation_id, status, idempotency_key, attempt_by\)\s*VALUES \(\$1, 'pending', \$2, \$3\)/);
    expect(params).toEqual([ID, "IDEM-1", STAFF_A]);
    expect(claims.get(ID)).toMatchObject({ status: "pending", attempt_by: STAFF_A });
  });

  it("null (shared login / system) is written as NULL", async () => {
    await acquireInvoiceClaim(ID, "IDEM-1", null);
    expect(claims.get(ID)?.attempt_by).toBeNull();
  });

  it("re-claim after an annulment overwrites attempt_by (a new attempt)", async () => {
    seed(ID, { status: "annulled", invoice_id: "NC-1", attempt_by: STAFF_A });
    await acquireInvoiceClaim(ID, "IDEM-2", STAFF_B);
    expect(claims.get(ID)).toMatchObject({ status: "pending", attempt_by: STAFF_B });
  });

  it("re-claim after an annulment by a shared login clears the previous owner", async () => {
    seed(ID, { status: "annulled", invoice_id: "NC-1", attempt_by: STAFF_A });
    await acquireInvoiceClaim(ID, "IDEM-2", null);
    expect(claims.get(ID)?.attempt_by).toBeNull();
  });

  it.each(["pending", "emitted", "unknown", "annulling"] as const)("a lost emission claim (%s) keeps the holder's attempt_by", async (status) => {
    seed(ID, { status, invoice_id: "INV-1", attempt_by: STAFF_A });
    await expect(acquireInvoiceClaim(ID, "IDEM-2", STAFF_B)).rejects.toBeInstanceOf(ConsultationAlreadyClaimedError);
    expect(claims.get(ID)).toMatchObject({ status, attempt_by: STAFF_A });
  });

  it("acquireAnnulmentClaim writes it in the guarded UPDATE itself (same statement, same WHERE)", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1", attempt_by: STAFF_A });
    await acquireAnnulmentClaim(ID, "INV-1", STAFF_B);
    const [sql, params] = queryMock.mock.calls.find(([q]) => String(q).includes("SET status = 'annulling'"))!;
    expect(sql).toContain("attempt_by = $3");
    expect(sql).toMatch(/WHERE consultation_id = \$1 AND status = 'emitted' AND invoice_id = \$2\s+RETURNING/);
    expect(params).toEqual([ID, "INV-1", STAFF_B]);
    expect(claims.get(ID)).toMatchObject({ status: "annulling", attempt_by: STAFF_B });
  });

  it.each([
    ["annulling", "INV-1"],
    ["pending", null],
    ["unknown", "INV-1"],
  ] as const)("a refused annulment (%s) keeps attempt_by", async (status, invoiceId) => {
    seed(ID, { status, invoice_id: invoiceId, attempt_by: STAFF_A });
    await expect(acquireAnnulmentClaim(ID, "INV-1", STAFF_B)).rejects.toBeInstanceOf(AnnulmentNotAllowedError);
    expect(claims.get(ID)?.attempt_by).toBe(STAFF_A);
  });

  it("an annulment against another invoice keeps attempt_by", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1", attempt_by: STAFF_A });
    await expect(acquireAnnulmentClaim(ID, "INV-B", STAFF_B)).rejects.toBeInstanceOf(AnnulmentInvoiceMismatchError);
    expect(claims.get(ID)).toMatchObject({ status: "emitted", attempt_by: STAFF_A });
  });

  it("a released annulment (Siigo created nothing) clears attempt_by: an emitted claim never names the annuller", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1", attempt_by: STAFF_A });
    await releaseAnnulmentClaim(await acquireAnnulmentClaim(ID, "INV-1", STAFF_B));
    expect(claims.get(ID)).toMatchObject({ status: "emitted", invoice_id: "INV-1", attempt_by: null });
  });

  it("the closing transitions never touch attempt_by: the claim keeps who started the attempt", async () => {
    await markClaimEmitted(await acquireInvoiceClaim(ID, "IDEM-1", STAFF_A), "INV-1");
    expect(claims.get(ID)).toMatchObject({ status: "emitted", attempt_by: STAFF_A });
    await acquireAnnulmentClaim(ID, "INV-1", STAFF_B);
    await markClaimAnnulled(ID, "NC-1");
    expect(claims.get(ID)).toMatchObject({ status: "annulled", attempt_by: STAFF_B });
    const writes = queryMock.mock.calls.map(([q]) => String(q)).filter((q) => /^\s*(UPDATE|INSERT)/.test(q));
    expect(writes.filter((q) => q.includes("attempt_by"))).toHaveLength(2);
  });
});

describe("P4/A2 T4 — acquireAnnulmentClaim and the credit-mode block", () => {
  it("reads the invoice's mode after the row lock and before the UPDATE, on the same client", async () => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    await acquireAnnulmentClaim(ID, "INV-1", null);
    const sqls = queryMock.mock.calls.map(([sql]) => String(sql).trim());
    const lockAt = sqls.findIndex((q) => q.endsWith("FOR UPDATE") && q.includes("FROM invoice_claims"));
    const modeAt = sqls.findIndex((q) => q.startsWith("SELECT payment_mode FROM invoices"));
    const updateAt = sqls.findIndex((q) => q.startsWith("UPDATE invoice_claims"));
    expect(lockAt).toBeGreaterThan(-1);
    expect(modeAt).toBeGreaterThan(lockAt);
    expect(updateAt).toBeGreaterThan(modeAt);
    expect(queryMock.mock.calls[modeAt][1]).toEqual(["INV-1"]);
  });

  it.each([
    ["credito", "credit"],
    [null, "unknown"],
    ["no-row", "unknown"],
  ] as const)("mode %s → CreditModeInvoiceError(%s), no UPDATE, claim stays `emitted`, ROLLBACK", async (mode, reason) => {
    seed(ID, { status: "emitted", invoice_id: "INV-1" });
    paymentModes.set("INV-1", mode);
    const err = await acquireAnnulmentClaim(ID, "INV-1", null).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CreditModeInvoiceError);
    expect((err as CreditModeInvoiceError).reason).toBe(reason);
    const sqls = queryMock.mock.calls.map(([sql]) => String(sql).trim());
    expect(sqls.some((q) => q.startsWith("UPDATE invoice_claims"))).toBe(false);
    expect(sqls).toContain("ROLLBACK");
    expect(claims.get(ID)?.status).toBe("emitted");
  });

  it("a claim that is not `emitted` keeps its own answer: the mode is not read", async () => {
    seed(ID, { status: "annulled", invoice_id: "NC-1" });
    paymentModes.set("INV-1", "credito");
    await expect(acquireAnnulmentClaim(ID, "INV-1", null)).rejects.toBeInstanceOf(AnnulmentNotAllowedError);
    expect(queryMock.mock.calls.some(([sql]) => String(sql).includes("payment_mode"))).toBe(false);
  });
});
