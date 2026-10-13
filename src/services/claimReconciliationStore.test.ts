import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Task 6.5 — `claimReconciliationStore` against an in-memory `invoice_claims`.
 * Same principle as `invoiceClaims.test.ts`: the fake derives every WHERE guard
 * and SET clause of a write from the SQL text it receives, so deleting a guard
 * in the source makes the fake write where Postgres would. Times are kept in
 * µs (like `timestamptz`) and the clock is the test's (`db.nowUs`).
 * The real-Postgres run of the same flows (lease races, µs identity) is
 * recorded in docs/AUDIT_REPORT.md §8.3 (6.5).
 */

interface Row {
  status: string;
  idempotency_key: string;
  invoice_id: string | null;
  claimed_us: number;
  attempt_us: number;
  last_error: string | null;
  checked_us: number | null;
  absent_count: number;
  first_absent_us: number | null;
  /** Task 8.11 — who started the attempt; `null` = shared login / system. */
  attempt_by: string | null;
}

const MIN = 60_000_000;

const { db, queryMock, releaseMock } = vi.hoisted(() => {
  const db = {
    rows: new Map<string, Row>(),
    nowUs: 0,
    snapshot: null as Map<string, Row> | null,
    log: [] as string[],
  };
  const releaseMock = vi.fn();
  const toDate = (us: number | null) => (us === null ? null : new Date(Math.floor(us / 1000)));
  const reliable = (r: Row) =>
    ((r.status === "pending" || r.status === "unknown") && r.attempt_us >= r.claimed_us) ||
    (r.status === "annulling" && r.attempt_us > r.claimed_us);
  const candidate = (r: Row) => r.status === "pending" || r.status === "unknown" || (r.status === "annulling" && r.last_error === null);

  /** Guards of a write's WHERE clause, read from the SQL text. */
  function whereHolds(sql: string, r: Row, params: unknown[]): boolean {
    const where = sql.slice(sql.indexOf("WHERE"));
    const p = (n: string) => params[Number(n) - 1];
    const status = where.match(/AND status = \$(\d)/);
    if (status && r.status !== p(status[1])) return false;
    const key = where.match(/AND idempotency_key = \$(\d)/);
    if (key && r.idempotency_key !== p(key[1])) return false;
    const invoice = where.match(/AND invoice_id IS NOT DISTINCT FROM \$(\d)/);
    if (invoice && r.invoice_id !== p(invoice[1])) return false;
    const attempt = where.match(/attempt_started_at\) \* 1000000\)::bigint = \$(\d)::bigint/);
    if (attempt && String(r.attempt_us) !== p(attempt[1])) return false;
    if (/AND \(status <> 'annulling' OR last_error IS NULL\)/.test(where) && r.status === "annulling" && r.last_error !== null) return false;
    const count = where.match(/AND reconcile_absent_count >= (\d+)/);
    if (count && r.absent_count < Number(count[1])) return false;
    const gap = where.match(/AND reconcile_first_absent_at <= now\(\) - \$(\d)::int \* interval '1 minute'/);
    if (gap && (r.first_absent_us === null || r.first_absent_us > db.nowUs - Number(p(gap[1])) * MIN)) return false;
    if (where.includes("attempt_started_at >= claimed_at") && !reliable(r)) return false;
    return true;
  }

  function applySet(sql: string, r: Row, params: unknown[]): Row {
    const set = sql.slice(sql.indexOf("SET"), sql.indexOf("WHERE"));
    const next = { ...r };
    const status = set.match(/status = '(\w+)'/);
    if (status) next.status = status[1];
    const invoice = set.match(/invoice_id = \$(\d)/);
    if (invoice) next.invoice_id = String(params[Number(invoice[1]) - 1]);
    const error = set.match(/last_error = \$(\d)/);
    if (error) next.last_error = String(params[Number(error[1]) - 1]);
    if (/last_error = NULL/.test(set)) next.last_error = null;
    if (/reconcile_checked_at = now\(\)/.test(set)) next.checked_us = db.nowUs;
    if (/reconcile_checked_at = NULL/.test(set)) next.checked_us = null;
    if (/reconcile_absent_count = 0/.test(set)) next.absent_count = 0;
    if (/reconcile_absent_count = LEAST\(reconcile_absent_count \+ 1, 32767\)/.test(set)) next.absent_count = Math.min(r.absent_count + 1, 32767);
    if (/reconcile_first_absent_at = NULL/.test(set)) next.first_absent_us = null;
    if (/reconcile_first_absent_at = COALESCE\(reconcile_first_absent_at, now\(\)\)/.test(set)) next.first_absent_us = r.first_absent_us ?? db.nowUs;
    if (/attempt_by = NULL/.test(set)) next.attempt_by = null;
    return next;
  }

  const queryMock = vi.fn(async (sql: string, params: unknown[] = []) => {
    const text = sql.trim();
    db.log.push(text.split(/\s+/).slice(0, 4).join(" "));
    if (text === "BEGIN") {
      db.snapshot = new Map([...db.rows].map(([k, v]) => [k, { ...v }]));
      return { rowCount: 0, rows: [] };
    }
    if (text === "COMMIT") {
      db.snapshot = null;
      return { rowCount: 0, rows: [] };
    }
    if (text === "ROLLBACK") {
      if (db.snapshot) db.rows = db.snapshot;
      db.snapshot = null;
      return { rowCount: 0, rows: [] };
    }

    // Lease: one statement, so atomic here as in Postgres.
    if (text.startsWith("UPDATE invoice_claims AS c")) {
      const [age, limit] = params as [number, number];
      const eligible = [...db.rows.entries()]
        .filter(([, r]) => candidate(r) && r.attempt_us < db.nowUs - Number(age) * MIN && (r.checked_us === null || r.checked_us < db.nowUs - 5 * MIN))
        .sort(([, a], [, b]) => (a.checked_us === null ? -1 : b.checked_us === null ? 1 : Number(a.checked_us - b.checked_us)) || Number(a.attempt_us - b.attempt_us))
        .slice(0, limit);
      const rows = eligible.map(([id, r]) => {
        r.checked_us = db.nowUs;
        return {
          consultation_id: id,
          status: r.status,
          idempotency_key: r.idempotency_key,
          invoice_id: r.invoice_id,
          attempt_started_at: toDate(r.attempt_us),
          attempt_us: String(r.attempt_us),
          claimed_at: toDate(r.claimed_us),
          last_error: r.last_error,
          reconcile_absent_count: r.absent_count,
          reconcile_first_absent_at: toDate(r.first_absent_us),
          attempt_reliable: reliable(r),
        };
      });
      return { rowCount: rows.length, rows };
    }

    // Row lock of `lockClaimIdentity`.
    if (/^SELECT status, idempotency_key, invoice_id/.test(text) && text.endsWith("FOR UPDATE")) {
      const r = db.rows.get(String(params[0]));
      if (!r) return { rowCount: 0, rows: [] };
      const gap = Number(params[1] as number);
      return {
        rowCount: 1,
        rows: [
          {
            status: r.status,
            idempotency_key: r.idempotency_key,
            invoice_id: r.invoice_id,
            attempt_us: String(r.attempt_us),
            last_error: r.last_error,
            reconcile_absent_count: r.absent_count,
            absent_gap_elapsed: r.first_absent_us === null ? null : r.first_absent_us <= db.nowUs - gap * MIN,
            attempt_reliable: reliable(r),
            ...(/\battempt_by\b/.test(text) ? { attempt_by: r.attempt_by } : {}),
          },
        ],
      };
    }

    if (text.startsWith("UPDATE invoice_claims")) {
      const id = String(params[0]);
      const r = db.rows.get(id);
      if (!r || !whereHolds(text, r, params)) return { rowCount: 0, rows: [] };
      const next = applySet(text, r, params);
      db.rows.set(id, next);
      const returning = text.slice(text.indexOf("RETURNING"));
      const rows = /RETURNING/.test(text)
        ? [
            {
              reconcile_absent_count: next.absent_count,
              reconcile_first_absent_at: toDate(next.first_absent_us),
              ...(/\battempt_by\b/.test(returning) ? { attempt_by: next.attempt_by } : {}),
            },
          ]
        : [];
      return { rowCount: 1, rows };
    }

    if (text.startsWith("DELETE FROM invoice_claims")) {
      const id = String(params[0]);
      const r = db.rows.get(id);
      if (!r || !whereHolds(text, r, params)) return { rowCount: 0, rows: [] };
      db.rows.delete(id);
      return { rowCount: 1, rows: [] };
    }

    throw new Error(`Unexpected SQL in test: ${text}`);
  });
  return { db, queryMock, releaseMock };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({ query: queryMock, connect: async () => ({ query: queryMock, release: releaseMock }) }),
}));

import type { Queryable } from "@/services/db";
import {
  leaseCandidates,
  lockClaimIdentity,
  recordCheck,
  recordAbsent,
  closeFoundInvoice,
  releaseIfProven,
  releaseAnnulmentIfProven,
  markAmbiguous,
  ambiguousEmissionMessage,
  type ClaimIdentity,
  type ReconcileCandidate,
} from "@/services/claimReconciliationStore";

const NOW = 1_791_207_077_352_720; // µs, with a sub-millisecond part a Date cannot hold

/** A client already inside the caller's transaction. */
const txClient = { query: queryMock } as unknown as Queryable;

function seed(id: string, row: Partial<Row> & { status: string }) {
  db.rows.set(id, {
    idempotency_key: `K-${id}`,
    invoice_id: null,
    claimed_us: NOW - 30 * MIN,
    attempt_us: NOW - 30 * MIN,
    last_error: null,
    checked_us: null,
    absent_count: 0,
    first_absent_us: null,
    attempt_by: null,
    ...row,
  });
}

const snapshot = (id: string) => (db.rows.has(id) ? { ...db.rows.get(id)! } : undefined);

async function leaseOne(id: string): Promise<ReconcileCandidate> {
  const leased = await leaseCandidates(15, 10);
  const found = leased.find((c) => c.identity.consultationId === id);
  if (!found) throw new Error(`${id} was not leased`);
  return found;
}

/** Move the clock past the lease so the same claim can be leased/written again. */
const advance = (minutes: number) => {
  db.nowUs += minutes * MIN;
};

beforeEach(() => {
  db.rows.clear();
  db.nowUs = NOW;
  db.snapshot = null;
  db.log = [];
  queryMock.mockClear();
  releaseMock.mockClear();
});

describe("leaseCandidates", () => {
  it("leases pending, unknown and reason-less annulling claims older than the minimum age, stamping reconcile_checked_at", async () => {
    seed("p", { status: "pending" });
    seed("u", { status: "unknown", last_error: "timeout" });
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 90 * 24 * 60 * MIN });
    const leased = await leaseCandidates(15, 10);
    expect(leased.map((c) => c.identity.consultationId).sort()).toEqual(["a", "p", "u"]);
    for (const id of ["p", "u", "a"]) expect(db.rows.get(id)!.checked_us).toBe(NOW);
  });

  it("returns the full identity, with attempt_started_at to the microsecond", async () => {
    seed("p", { status: "pending", attempt_us: NOW - 20 * MIN + 7, claimed_us: NOW - 20 * MIN + 7 });
    const [c] = await leaseCandidates(15, 10);
    expect(c.identity).toEqual({
      consultationId: "p",
      status: "pending",
      idempotencyKey: "K-p",
      invoiceId: null,
      attemptStartedUs: (NOW - 20 * MIN + 7).toString(),
    });
    expect(c.attemptStartedAt).toBeInstanceOf(Date);
    expect(c.attemptStartReliable).toBe(true);
    expect(c).toMatchObject({ absentCount: 0, firstAbsentAt: null, lastError: null });
  });

  it("two leases back to back (cron + queue): the second gets nothing", async () => {
    seed("p1", { status: "pending" });
    seed("p2", { status: "unknown" });
    const [a, b] = await Promise.all([leaseCandidates(15, 10), leaseCandidates(15, 10)]);
    expect(a).toHaveLength(2);
    expect(b).toEqual([]);
  });

  it("the same claim is leasable again only after 5 minutes", async () => {
    seed("p", { status: "pending" });
    await leaseCandidates(15, 10);
    advance(4);
    expect(await leaseCandidates(15, 10)).toEqual([]);
    advance(2);
    expect(await leaseCandidates(15, 10)).toHaveLength(1);
  });

  it.each([
    ["emitted", null],
    ["annulled", null],
    ["annulling", "La DIAN rechazó la nota crédito NC-9"],
  ] as const)("a '%s' claim (last_error %s) is never a candidate", async (status, lastError) => {
    seed("x", { status, last_error: lastError, invoice_id: "INV-X" });
    expect(await leaseCandidates(15, 10)).toEqual([]);
  });

  it("an attempt younger than the minimum age is not a candidate", async () => {
    seed("young", { status: "pending", attempt_us: NOW - 14 * MIN });
    expect(await leaseCandidates(15, 10)).toEqual([]);
  });

  it("a fresh annulment of an old invoice is judged by its attempt start, not by claimed_at", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 100 * 24 * 60 * MIN, attempt_us: NOW - 2 * MIN });
    expect(await leaseCandidates(15, 10)).toEqual([]);
  });

  it("forces the minimum age to 10 minutes and caps the batch at 10", async () => {
    await leaseCandidates(1, 50);
    expect(queryMock.mock.calls[0][1]).toEqual([10, 10]);
    await leaseCandidates(15.2, 3);
    expect(queryMock.mock.calls[1][1]).toEqual([16, 3]);
  });

  it.each([NaN, Infinity])("rejects a minimum age of %s without touching the database", async (age) => {
    await expect(leaseCandidates(age, 10)).rejects.toThrow(RangeError);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it.each([0, -1, 2.5])("rejects a limit of %s", async (limit) => {
    await expect(leaseCandidates(15, limit)).rejects.toThrow(RangeError);
  });

  it("never-checked claims go first", async () => {
    seed("checked", { status: "pending", attempt_us: NOW - 120 * MIN, checked_us: NOW - 60 * MIN });
    seed("never", { status: "pending", attempt_us: NOW - 60 * MIN });
    const [c] = await leaseCandidates(15, 1);
    expect(c.identity.consultationId).toBe("never");
  });

  it("flags an unreliable start (§H 6.1) instead of hiding the claim", async () => {
    seed("old", { status: "pending", claimed_us: NOW - 60 * MIN, attempt_us: NOW - 9 * 24 * 60 * MIN });
    seed("ann", { status: "annulling", invoice_id: "INV-1", claimed_us: NOW - 60 * MIN, attempt_us: NOW - 60 * MIN });
    const leased = await leaseCandidates(15, 10);
    expect(leased.map((c) => [c.identity.consultationId, c.attemptStartReliable]).sort()).toEqual([
      ["ann", false],
      ["old", false],
    ]);
  });

  describe("SQL shape (what the fake cannot race)", () => {
    const leaseSql = async () => {
      await leaseCandidates(15, 10);
      return String(queryMock.mock.calls[0][0]);
    };

    it("is one UPDATE … RETURNING over a FOR UPDATE SKIP LOCKED pick", async () => {
      const sql = await leaseSql();
      expect(sql).toMatch(/^UPDATE invoice_claims AS c\s+SET reconcile_checked_at = now\(\)/);
      expect(sql).toContain("FOR UPDATE SKIP LOCKED");
      expect(sql).toContain("RETURNING");
    });

    it("repeats the eligibility (state, age, 5-min lease) on the outer row, not only in the pick", async () => {
      const sql = await leaseSql();
      const outer = sql.slice(sql.indexOf(") AS picked"));
      expect(outer).toContain("c.reconcile_checked_at < now() - interval '5 minutes'");
      expect(outer).toContain("c.attempt_started_at < now() - $1::int * interval '1 minute'");
      expect(outer).toContain("(c.status IN ('pending', 'unknown') OR (c.status = 'annulling' AND c.last_error IS NULL))");
      const inner = sql.slice(0, sql.indexOf(") AS picked"));
      expect(inner).toContain("reconcile_checked_at < now() - interval '5 minutes'");
    });

    it("orders by reconcile_checked_at NULLS FIRST in the statement (the partial index does not give that order, §H 6.1)", async () => {
      expect(await leaseSql()).toContain("ORDER BY reconcile_checked_at ASC NULLS FIRST");
    });

    it("computes the reliable-start rule in SQL at µs precision", async () => {
      const sql = await leaseSql();
      expect(sql).toContain("(c.status IN ('pending', 'unknown') AND c.attempt_started_at >= c.claimed_at)");
      expect(sql).toContain("(c.status = 'annulling' AND c.attempt_started_at > c.claimed_at)");
      expect(sql).toContain("(extract(epoch FROM c.attempt_started_at) * 1000000)::bigint");
    });
  });
});

/** Identity of a claim as leased, for writes. */
async function identityOf(id: string): Promise<ClaimIdentity> {
  return (await leaseOne(id)).identity;
}

describe("identity guard (§8.2-B)", () => {
  type Change = [string, Partial<Row>];
  const changes: Change[] = [
    ["a new attempt (re-claim with another key)", { idempotency_key: "K-NEW" }],
    ["attempt_started_at moved by 1 µs", { attempt_us: NOW - 30 * MIN + 1 }],
    ["status moved pending → unknown", { status: "unknown" }],
    ["status moved to emitted (route closed it late)", { status: "emitted", invoice_id: "INV-9" }],
  ];

  it.each(changes)("%s → claim_changed and nothing written, for every write", async (_label, change) => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    Object.assign(db.rows.get("c")!, change);
    const before = snapshot("c");
    advance(20);
    expect(await recordCheck(identity)).toEqual({ outcome: "claim_changed" });
    expect(await recordAbsent(identity)).toEqual({ outcome: "claim_changed" });
    expect(await markAmbiguous(identity, 2)).toEqual({ outcome: "claim_changed" });
    expect(await releaseIfProven(identity, { absentGapMin: 10 })).toEqual({ outcome: "claim_changed" });
    expect(await closeFoundInvoice(txClient, identity, "INV-1")).toEqual({ outcome: "claim_changed" });
    expect(snapshot("c")).toEqual(before);
  });

  it.each(changes)("lockClaimIdentity alone: %s → null", async (_label, change) => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    expect(await lockClaimIdentity(txClient, identity)).toMatchObject({ absentCount: 0, attemptStartReliable: true });
    Object.assign(db.rows.get("c")!, change);
    expect(await lockClaimIdentity(txClient, identity)).toBeNull();
  });

  /** The row as the lock would report it for `identity` (a lock that cannot see a concurrent change). */
  const staleLock = (identity: ClaimIdentity, extra: Record<string, unknown> = {}) => async () => ({
    rowCount: 1,
    rows: [
      {
        status: identity.status,
        idempotency_key: identity.idempotencyKey,
        invoice_id: identity.invoiceId,
        attempt_us: identity.attemptStartedUs,
        last_error: null,
        reconcile_absent_count: 1,
        absent_gap_elapsed: true,
        attempt_reliable: true,
        ...extra,
      },
    ],
  });

  type Write = [string, (identity: ClaimIdentity) => Promise<unknown>];
  const writes: Write[] = [
    ["recordCheck", (i) => recordCheck(i)],
    ["recordAbsent", (i) => recordAbsent(i)],
    ["markAmbiguous", (i) => markAmbiguous(i, 2)],
    ["releaseIfProven", (i) => releaseIfProven(i, { absentGapMin: 10 })],
  ];

  it.each(writes)("%s: the write itself repeats the identity (a stale lock cannot let it through)", async (_name, write) => {
    seed("c", { status: "pending", absent_count: 1, first_absent_us: NOW - 60 * MIN });
    const identity = await identityOf("c");
    db.rows.get("c")!.idempotency_key = "K-NEW"; // re-claimed after the lock read it
    const before = snapshot("c");
    queryMock.mockImplementationOnce(async () => ({ rowCount: 0, rows: [] })); // BEGIN
    queryMock.mockImplementationOnce(staleLock(identity));
    expect(await write(identity)).toEqual({ outcome: "claim_changed" });
    expect(snapshot("c")).toEqual(before);
  });

  it("closeFoundInvoice given a client OUTSIDE a transaction: the UPDATE's own identity guard → claim_changed", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    db.rows.get("c")!.idempotency_key = "K-NEW";
    queryMock.mockImplementationOnce(staleLock(identity));
    expect(await closeFoundInvoice(txClient, identity, "INV-1")).toEqual({ outcome: "claim_changed" });
    expect(db.rows.get("c")).toMatchObject({ status: "pending", invoice_id: null });
  });

  it("every write's WHERE names the full identity", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    queryMock.mockClear();
    await recordAbsent(identity);
    const update = String(queryMock.mock.calls.find(([q]) => String(q).trim().startsWith("UPDATE"))![0]);
    expect(update).toContain("consultation_id = $1 AND status = $2 AND idempotency_key = $3");
    expect(update).toContain("AND invoice_id IS NOT DISTINCT FROM $4 AND (extract(epoch FROM attempt_started_at) * 1000000)::bigint = $5::bigint");
    expect(update).toContain("AND (status <> 'annulling' OR last_error IS NULL)");
  });

  it("a released claim (row gone) → claim_changed", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    db.rows.delete("c");
    expect(await recordAbsent(identity)).toEqual({ outcome: "claim_changed" });
    expect(db.rows.has("c")).toBe(false);
  });

  it("an annulling claim that gained a reason (credit note not accepted, 4.9) → claim_changed", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 9 * 24 * 60 * MIN });
    const identity = await identityOf("a");
    db.rows.get("a")!.last_error = "La DIAN rechazó la nota crédito NC-1";
    expect(await lockClaimIdentity(txClient, identity)).toBeNull();
    expect(await recordCheck(identity)).toEqual({ outcome: "claim_changed" });
  });

  it("an annulling claim whose invoice changed → claim_changed", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 9 * 24 * 60 * MIN });
    const identity = await identityOf("a");
    db.rows.get("a")!.invoice_id = "INV-B";
    expect(await recordCheck(identity)).toEqual({ outcome: "claim_changed" });
  });

  it("locks the row FOR UPDATE inside a transaction, before writing", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    db.log = [];
    await recordAbsent(identity);
    expect(db.log[0]).toBe("BEGIN");
    expect(db.log[1]).toMatch(/^SELECT status, idempotency_key, invoice_id/);
    expect(db.log[2]).toMatch(/^UPDATE invoice_claims/);
    expect(db.log.at(-1)).toBe("COMMIT");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("a database error rolls back and releases the client", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    queryMock.mockImplementationOnce(async () => ({ rowCount: 0, rows: [] })); // BEGIN
    queryMock.mockImplementationOnce(async () => {
      throw new Error("db down");
    });
    await expect(recordAbsent(identity)).rejects.toThrow("db down");
    expect(queryMock.mock.calls.map(([q]) => String(q).trim())).toContain("ROLLBACK");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });
});

describe("recordCheck / recordAbsent", () => {
  it("recordCheck only moves reconcile_checked_at", async () => {
    seed("c", { status: "pending", absent_count: 1, first_absent_us: NOW - 3 * MIN });
    const identity = await identityOf("c");
    advance(1);
    expect(await recordCheck(identity)).toEqual({ outcome: "ok" });
    expect(db.rows.get("c")).toMatchObject({ status: "pending", checked_us: db.nowUs, absent_count: 1, first_absent_us: NOW - 3 * MIN });
  });

  it("counts absences and keeps the FIRST absent time", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    const first = await recordAbsent(identity);
    expect(first).toMatchObject({ outcome: "ok", absentCount: 1 });
    advance(12);
    const second = await recordAbsent(identity);
    expect(second).toMatchObject({ outcome: "ok", absentCount: 2 });
    expect(db.rows.get("c")!.first_absent_us).toBe(NOW);
    expect(db.rows.get("c")!.checked_us).toBe(NOW + 12 * MIN);
  });

  it("an unreliable start never counts an absence (only the check time moves)", async () => {
    seed("c", { status: "unknown", claimed_us: NOW - 60 * MIN, attempt_us: NOW - 9 * 24 * 60 * MIN });
    const identity = await identityOf("c");
    advance(1);
    expect(await recordAbsent(identity)).toEqual({ outcome: "unreliable_start" });
    expect(db.rows.get("c")).toMatchObject({ absent_count: 0, first_absent_us: null, checked_us: db.nowUs });
  });

  it("works for a reason-less annulling claim", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 9 * 24 * 60 * MIN });
    const identity = await identityOf("a");
    expect(await recordAbsent(identity)).toMatchObject({ outcome: "ok", absentCount: 1 });
  });
});

describe("closeFoundInvoice", () => {
  it.each(["pending", "unknown"] as const)("%s → emitted on the found invoice, evidence wiped", async (status) => {
    seed("c", { status, last_error: status === "unknown" ? "timeout" : null, absent_count: 1, first_absent_us: NOW - MIN });
    const identity = await identityOf("c");
    expect(await closeFoundInvoice(txClient, identity, "INV-77")).toEqual({ outcome: "ok", attemptBy: null });
    expect(db.rows.get("c")).toMatchObject({
      status: "emitted",
      invoice_id: "INV-77",
      last_error: null,
      checked_us: null,
      absent_count: 0,
      first_absent_us: null,
    });
  });

  it("runs in the caller's client: no BEGIN/COMMIT of its own", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    db.log = [];
    await closeFoundInvoice(txClient, identity, "INV-1");
    expect(db.log).not.toContain("BEGIN");
    expect(db.log).not.toContain("COMMIT");
  });

  it("refuses an annulling identity (that close is closeAnnulmentClaim) without touching the database", async () => {
    const identity: ClaimIdentity = { consultationId: "a", status: "annulling", idempotencyKey: "K", invoiceId: "INV", attemptStartedUs: "1" };
    await expect(closeFoundInvoice(txClient, identity, "INV-1")).rejects.toThrow(/no aplica/);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("refuses an empty invoice id", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    await expect(closeFoundInvoice(txClient, identity, " ")).rejects.toThrow(/sin id de factura/);
    expect(db.rows.get("c")!.status).toBe("pending");
  });
});

/**
 * A release call IS the latest complete absent scan (6.7 calls it instead of
 * `recordAbsent` when auto-release is on). Proof = an earlier absence whose
 * streak started ≥ gap ago → two absent scans ≥ gap apart (P6).
 */
describe("releaseIfProven", () => {
  it("absent at t0, absent again at t0+10 min → the claim is deleted", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    await recordAbsent(identity);
    advance(10);
    expect(await releaseIfProven(identity, { absentGapMin: 10 })).toEqual({ outcome: "released" });
    expect(db.rows.has("c")).toBe(false);
  });

  it("the first absent scan is recorded, never released (not_proven, count 1)", async () => {
    seed("c", { status: "unknown" });
    const identity = await identityOf("c");
    expect(await releaseIfProven(identity, { absentGapMin: 10 })).toMatchObject({ outcome: "not_proven", absentCount: 1 });
    expect(db.rows.get("c")).toMatchObject({ status: "unknown", absent_count: 1, first_absent_us: NOW });
  });

  it("absences at t0 and t0+5, release call at t0+9 → not_proven (count 3); at t0+10 → released", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    await recordAbsent(identity);
    advance(5);
    await recordAbsent(identity);
    advance(4);
    expect(await releaseIfProven(identity, { absentGapMin: 10 })).toMatchObject({ outcome: "not_proven", absentCount: 3 });
    advance(1);
    expect(await releaseIfProven(identity, { absentGapMin: 10 })).toEqual({ outcome: "released" });
  });

  it("not proven on the locked row → no DELETE is even sent", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    await recordAbsent(identity);
    advance(9);
    await releaseIfProven(identity, { absentGapMin: 10 });
    expect(queryMock.mock.calls.some(([q]) => String(q).startsWith("DELETE"))).toBe(false);
  });

  it("a gap below 10 minutes is raised to 10", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    await recordAbsent(identity);
    advance(5);
    expect(await releaseIfProven(identity, { absentGapMin: 1 })).toMatchObject({ outcome: "not_proven" });
    expect(db.rows.has("c")).toBe(true);
  });

  it("an unreliable start is never released nor counted, whatever the stored evidence", async () => {
    seed("c", { status: "pending", claimed_us: NOW - 60 * MIN, attempt_us: NOW - 9 * 24 * 60 * MIN, absent_count: 5, first_absent_us: NOW - 24 * 60 * MIN });
    const identity = await identityOf("c");
    expect(await releaseIfProven(identity, { absentGapMin: 10 })).toEqual({ outcome: "unreliable_start" });
    expect(db.rows.get("c")).toMatchObject({ absent_count: 5 });
  });

  it("the DELETE itself carries the identity and the proof", async () => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    await recordAbsent(identity);
    advance(10);
    await releaseIfProven(identity, { absentGapMin: 10 });
    const [sql, params] = queryMock.mock.calls.find(([q]) => String(q).startsWith("DELETE"))!;
    expect(sql).toMatch(/^DELETE FROM invoice_claims WHERE consultation_id = \$1 AND status = \$2 AND idempotency_key = \$3/);
    expect(sql).toContain("AND reconcile_absent_count >= 1 AND reconcile_first_absent_at <= now() - $6::int * interval '1 minute'");
    expect(sql).toContain("attempt_started_at >= claimed_at");
    expect(params).toEqual([identity.consultationId, "pending", identity.idempotencyKey, null, identity.attemptStartedUs, 10]);
  });

  it("proof in JS but not in the row (stale lock) → no release, the absence is not recorded either", async () => {
    seed("c", { status: "pending", absent_count: 1, first_absent_us: NOW - 2 * MIN });
    const identity = await identityOf("c");
    queryMock.mockImplementationOnce(async () => ({ rowCount: 0, rows: [] })); // BEGIN
    queryMock.mockImplementationOnce(async () => ({
      rowCount: 1,
      rows: [{ status: "pending", idempotency_key: identity.idempotencyKey, invoice_id: null, attempt_us: identity.attemptStartedUs, last_error: null, reconcile_absent_count: 1, absent_gap_elapsed: true, attempt_reliable: true }],
    }));
    expect(await releaseIfProven(identity, { absentGapMin: 10 })).toMatchObject({ outcome: "not_proven", absentCount: 2 });
    expect(db.rows.has("c")).toBe(true);
  });

  it("refuses an annulling identity", async () => {
    const identity: ClaimIdentity = { consultationId: "a", status: "annulling", idempotencyKey: "K", invoiceId: "INV", attemptStartedUs: "1" };
    await expect(releaseIfProven(identity, { absentGapMin: 10 })).rejects.toThrow(/no aplica/);
  });
});

describe("releaseAnnulmentIfProven", () => {
  const ann = () => seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 90 * 24 * 60 * MIN });

  it("proven absence of the credit note → back to emitted on the same invoice, evidence wiped", async () => {
    ann();
    const identity = await identityOf("a");
    await recordAbsent(identity);
    advance(11);
    expect(await releaseAnnulmentIfProven(identity, { absentGapMin: 10 })).toEqual({ outcome: "released" });
    expect(db.rows.get("a")).toMatchObject({ status: "emitted", invoice_id: "INV-A", last_error: null, absent_count: 0, checked_us: null });
  });

  it("not proven → stays annulling, the absence is recorded", async () => {
    ann();
    const identity = await identityOf("a");
    expect(await releaseAnnulmentIfProven(identity, { absentGapMin: 10 })).toMatchObject({ outcome: "not_proven", absentCount: 1 });
    expect(db.rows.get("a")).toMatchObject({ status: "annulling", absent_count: 1 });
  });

  it("refuses an emission identity", async () => {
    const identity: ClaimIdentity = { consultationId: "c", status: "pending", idempotencyKey: "K", invoiceId: null, attemptStartedUs: "1" };
    await expect(releaseAnnulmentIfProven(identity, { absentGapMin: 10 })).rejects.toThrow(/no aplica/);
  });
});

/**
 * Task 8.11 — the attempt's owner travels from the locked claim to the rows a
 * close writes; a release back to `emitted` never leaves the annulment's owner
 * on a claim that now stands for the emission.
 */
describe("attempt owner (task 8.11)", () => {
  it("closeFoundInvoice returns the closed attempt's attempt_by from its own guarded UPDATE", async () => {
    seed("c", { status: "pending", attempt_by: "u-1" });
    const identity = await identityOf("c");
    expect(await closeFoundInvoice(txClient, identity, "INV-1")).toEqual({ outcome: "ok", attemptBy: "u-1" });
    expect(db.rows.get("c")!.attempt_by).toBe("u-1");
  });

  it("closeFoundInvoice: attempt_by NULL → attemptBy null", async () => {
    seed("c", { status: "unknown", last_error: "timeout" });
    const identity = await identityOf("c");
    expect(await closeFoundInvoice(txClient, identity, "INV-1")).toEqual({ outcome: "ok", attemptBy: null });
  });

  it("closeFoundInvoice reads attempt_by in the same statement that closes the claim", async () => {
    seed("c", { status: "pending", attempt_by: "u-1" });
    const identity = await identityOf("c");
    queryMock.mockClear();
    await closeFoundInvoice(txClient, identity, "INV-1");
    const update = queryMock.mock.calls.map(([sql]) => String(sql)).find((sql) => sql.trim().startsWith("UPDATE invoice_claims"))!;
    expect(update).toMatch(/SET status = 'emitted'[\s\S]*WHERE[\s\S]*RETURNING attempt_by\s*$/);
  });

  it("lockClaimIdentity reports attempt_by of the locked row (the annulment's owner on annulling)", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 90 * 24 * 60 * MIN, attempt_by: "u-annul" });
    const identity = await identityOf("a");
    expect(await lockClaimIdentity(txClient, identity)).toMatchObject({ attemptBy: "u-annul" });
    db.rows.get("a")!.attempt_by = null;
    expect(await lockClaimIdentity(txClient, identity)).toMatchObject({ attemptBy: null });
  });

  it("releaseAnnulmentIfProven → emitted with attempt_by cleared (the annulment's owner did not emit the invoice)", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 90 * 24 * 60 * MIN, attempt_by: "u-annul" });
    const identity = await identityOf("a");
    await recordAbsent(identity);
    advance(11);
    expect(await releaseAnnulmentIfProven(identity, { absentGapMin: 10 })).toEqual({ outcome: "released" });
    expect(db.rows.get("a")).toMatchObject({ status: "emitted", invoice_id: "INV-A", attempt_by: null });
  });

  it("releaseAnnulmentIfProven not proven → stays annulling, attempt_by kept", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 90 * 24 * 60 * MIN, attempt_by: "u-annul" });
    const identity = await identityOf("a");
    expect((await releaseAnnulmentIfProven(identity, { absentGapMin: 10 })).outcome).toBe("not_proven");
    expect(db.rows.get("a")).toMatchObject({ status: "annulling", attempt_by: "u-annul" });
  });

  it("check, absent and ambiguous writes never touch attempt_by", async () => {
    seed("c", { status: "pending", attempt_by: "u-1" });
    const identity = await identityOf("c");
    await recordCheck(identity);
    await recordAbsent(identity);
    await markAmbiguous(identity, 2);
    expect(db.rows.get("c")).toMatchObject({ status: "unknown", attempt_by: "u-1" });
    const writes = queryMock.mock.calls.map(([sql]) => String(sql)).filter((sql) => sql.trim().startsWith("UPDATE invoice_claims"));
    for (const sql of writes) expect(sql.slice(sql.indexOf("SET"), sql.indexOf("WHERE"))).not.toContain("attempt_by");
  });
});

describe("markAmbiguous", () => {
  it("pending → unknown with the marker and the count in last_error; the absent streak ends", async () => {
    seed("c", { status: "pending", idempotency_key: "abc123" });
    const identity = await identityOf("c");
    await recordAbsent(identity);
    expect(await markAmbiguous(identity, 3)).toEqual({ outcome: "ok" });
    const row = db.rows.get("c")!;
    expect(row).toMatchObject({ status: "unknown", absent_count: 0, first_absent_us: null });
    expect(row.last_error).toBe(ambiguousEmissionMessage(3, "abc123"));
    expect(row.last_error).toContain("3 facturas con la marca FEV:abc123");
    expect(row.last_error).toMatch(/Anule la sobrante/);
  });

  it("an unknown claim keeps the route's diagnosis after the reason, and its first resolved_at", async () => {
    seed("c", { status: "unknown", idempotency_key: "abc123", last_error: "Siigo respondió 502 al crear la factura." });
    const identity = await identityOf("c");
    await markAmbiguous(identity, 2);
    const row = db.rows.get("c")!;
    expect(row.last_error).toMatch(/^Siigo tiene 2 facturas con la marca FEV:abc123/);
    expect(row.last_error).toContain("Error original: Siigo respondió 502 al crear la factura.");
    const update = String(queryMock.mock.calls.find(([q]) => String(q).includes("SET status = 'unknown'"))![0]);
    expect(update).toContain("resolved_at = COALESCE(resolved_at, now())");
  });

  it("a repeated ambiguity replaces its own reason instead of nesting it", async () => {
    seed("c", { status: "unknown", idempotency_key: "k1", last_error: "timeout del POST" });
    let identity = await identityOf("c");
    await markAmbiguous(identity, 2);
    advance(6);
    identity = await identityOf("c");
    await markAmbiguous(identity, 3);
    expect(db.rows.get("c")!.last_error).toBe(ambiguousEmissionMessage(3, "k1", "timeout del POST"));
    expect(db.rows.get("c")!.last_error!.match(/Siigo tiene/g)).toHaveLength(1);
  });

  it("annulling keeps its state and gets NO reason (a reason means a credit note the DIAN did not accept)", async () => {
    seed("a", { status: "annulling", invoice_id: "INV-A", claimed_us: NOW - 9 * 24 * 60 * MIN, absent_count: 1, first_absent_us: NOW - MIN });
    const identity = await identityOf("a");
    expect(await markAmbiguous(identity, 2)).toEqual({ outcome: "ok" });
    expect(db.rows.get("a")).toMatchObject({ status: "annulling", last_error: null, absent_count: 0, first_absent_us: null });
  });

  it.each([1, 0, 2.5])("rejects a count of %s", async (n) => {
    seed("c", { status: "pending" });
    const identity = await identityOf("c");
    await expect(markAmbiguous(identity, n)).rejects.toThrow(RangeError);
  });

  it("the message fits last_error", () => {
    expect(ambiguousEmissionMessage(99, "x".repeat(600)).length).toBeLessThanOrEqual(500);
    expect(ambiguousEmissionMessage(2, "k", "y".repeat(600)).length).toBeLessThanOrEqual(500);
  });
});
