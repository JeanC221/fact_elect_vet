import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * C-19 — `credit_note_claims`. Same technique as `invoiceClaims.test.ts`
 * (H-19): the fake pool's behavior is DERIVED FROM THE SQL TEXT (status
 * guards, the IN-list of active statuses, the FOR UPDATE lock), so deleting a
 * clause from the source makes the fake behave like Postgres without it and
 * the behavioral assertions fail.
 *
 * What a fake canNOT prove is the concurrency guarantee of `FOR UPDATE`.
 * That was measured separately against a real Postgres (two concurrent
 * transactions) — see `scripts/verificar-lock-nc.ts` and PROJECT_STATE C-19.
 */

interface InvoiceClaimFake { status: string; invoice_id: string | null }
interface CnFake {
  original_consultation_id: string;
  siigo_invoice_id: string;
  status: string;
  siigo_credit_note_id: string | null;
  dian_reason: number;
  amount_cents: string; // bigint → string, like node-postgres
  claimed_at: Date;
  resolved_at: Date | null;
  last_error: string | null;
  /** Task 8.9 — absent on seeded rows that predate it. */
  attempt_by?: string | null;
  /** M.2b — the attempt identity the post-Siigo writes are fenced on. */
  idempotency_key?: string;
  claimed_us?: string;
}

const { queryMock, releaseMock, invoiceClaims, cn, log, race, paymentModes } = vi.hoisted(() => {
  /** When set, the FOR UPDATE read of credit_note_claims misses a row committed concurrently. */
  const race = { hideExisting: false };
  /** P4/A2 T4 — `invoices.payment_mode` by invoice id; absent = `'contado'`, `"no-row"` = no `invoices` row. */
  const paymentModes = new Map<string, string | null>();
  const invoiceClaims = new Map<string, InvoiceClaimFake>();
  const cn = new Map<string, CnFake>();
  const log: string[] = [];

  const rowOf = (id: string, r: CnFake) => ({ provet_credit_note_id: id, ...r });
  // M.2b — each acquisition gets its own `claimed_at`, as `now()` of its own transaction would.
  let clock = 1_700_000_000_000_000;
  const nextUs = () => String((clock += 1));
  /**
   * M.2b — `idempotency_key = $2 AND <claimed_at µs> = $3::bigint`, and the
   * idempotent arm `(status = 'pending' OR (status = $4 AND siigo_credit_note_id = $5))`,
   * read from the SQL: a dropped clause stops being checked.
   */
  const OWN_ARM = /AND \(status = 'pending' OR \(status = \$4 AND siigo_credit_note_id = \$5\)\)/;
  function fenceRefuses(sql: string, params: unknown[], row: CnFake): boolean {
    if (/idempotency_key\s*=\s*\$2/.test(sql) && row.idempotency_key !== params[1]) return true;
    if (/claimed_at\) \* 1000000\)::bigint\s*=\s*\$3::bigint/.test(sql) && row.claimed_us !== params[2]) return true;
    if (OWN_ARM.test(sql)) return !(row.status === "pending" || (row.status === params[3] && row.siigo_credit_note_id === params[4]));
    return false;
  }
  const statusGuard = (sql: string) => sql.match(/AND\s+status\s*=\s*'(\w+)'/)?.[1] ?? null;
  const neqGuard = (sql: string) => sql.match(/status\s*<>\s*'(\w+)'/)?.[1] ?? null;

  const queryMock = vi.fn(async (sql: string, params: unknown[] = []) => {
    const s = sql.trim();
    if (s.startsWith("SELECT payment_mode FROM invoices WHERE invoice_id = $1")) {
      log.push("SELECT payment_mode");
      const mode = paymentModes.has(String(params[0])) ? paymentModes.get(String(params[0])) : "contado";
      return mode === "no-row" ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ payment_mode: mode }] };
    }
    log.push(s.split(/\s+/).slice(0, 3).join(" "));
    if (s === "BEGIN" || s === "COMMIT" || s === "ROLLBACK") return { rowCount: 0, rows: [] };

    if (s.startsWith("SELECT status, invoice_id FROM invoice_claims")) {
      const r = invoiceClaims.get(String(params[0]));
      return r ? { rowCount: 1, rows: [r] } : { rowCount: 0, rows: [] };
    }
    if (s.includes("SUM(amount_cents)")) {
      const inList = (s.match(/status IN \(([^)]*)\)/)?.[1] ?? "").split(",").map((x) => x.trim().replace(/'/g, "")).filter(Boolean);
      const excludeSelf = s.includes("provet_credit_note_id <> $2");
      const byInvoice = /WHERE\s+siigo_invoice_id\s*=\s*\$1/.test(s);
      let sum = 0;
      for (const [id, r] of cn) {
        if (byInvoice && r.siigo_invoice_id !== params[0]) continue;
        if (inList.length && !inList.includes(r.status)) continue;
        if (excludeSelf && id === params[1]) continue;
        sum += Number(r.amount_cents);
      }
      return { rowCount: 1, rows: [{ credited: String(sum) }] };
    }
    if (s.startsWith("INSERT INTO credit_note_claims")) {
      const id = String(params[0]);
      const current = cn.get(id);
      const guard = s.match(/WHERE\s+credit_note_claims\.status\s*=\s*'(\w+)'/)?.[1];
      if (current && guard && current.status !== guard) return { rowCount: 0, rows: [] };
      // Task 8.9 — derived from the SQL text: the column's VALUES slot on insert;
      // on the conflict path only `attempt_by = EXCLUDED.attempt_by` overwrites it.
      const cols = (s.match(/credit_note_claims\s*\(([^)]*)\)/)?.[1] ?? "").split(",").map((c) => c.trim());
      const values = (s.match(/VALUES\s*\(([^)]*)\)/)?.[1] ?? "").split(",").map((v) => v.trim());
      const slot = values[cols.indexOf("attempt_by")]?.match(/^\$(\d+)$/)?.[1];
      const inserted = slot ? (params[Number(slot) - 1] as string | null) : null;
      const attemptBy = current && !/attempt_by = EXCLUDED\.attempt_by/.test(s) ? (current.attempt_by ?? null) : inserted;
      const claimedUs = nextUs();
      cn.set(id, {
        idempotency_key: String(params[4]),
        claimed_us: claimedUs,
        attempt_by: attemptBy,
        original_consultation_id: String(params[1]),
        siigo_invoice_id: String(params[2]),
        status: "pending",
        siigo_credit_note_id: null,
        dian_reason: Number(params[3]),
        amount_cents: String(params[5]),
        claimed_at: new Date(),
        resolved_at: null,
        last_error: null,
      });
      return { rowCount: 1, rows: [{ provet_credit_note_id: id, claimed_us: claimedUs }] };
    }
    if (s.startsWith("UPDATE credit_note_claims")) {
      const id = String(params[0]);
      const current = cn.get(id);
      if (!current) return { rowCount: 0, rows: [] };
      const g = statusGuard(s);
      if (g && current.status !== g) return { rowCount: 0, rows: [] };
      if (fenceRefuses(s, params, current)) return { rowCount: 0, rows: [] };
      const set = s.match(/SET status = '(\w+)'/)?.[1];
      const next = { ...current };
      if (set) next.status = set;
      // `col = $N` assignments (not the WHERE's `= $1`), read from the SQL text.
      const assigned = (col: string) => s.match(new RegExp(`(?:SET|,)\\s+${col}\\s*=\\s*\\$(\\d+)`))?.[1];
      const st = assigned("status");
      if (st) next.status = String(params[Number(st) - 1]);
      const sid = assigned("siigo_credit_note_id");
      if (sid) next.siigo_credit_note_id = String(params[Number(sid) - 1]);
      const le = assigned("last_error");
      if (le) next.last_error = params[Number(le) - 1] === null ? null : String(params[Number(le) - 1]);
      if (/last_error = NULL/.test(s)) next.last_error = null;
      cn.set(id, next);
      return { rowCount: 1, rows: [] };
    }
    if (s.startsWith("DELETE FROM credit_note_claims")) {
      const id = String(params[0]);
      const current = cn.get(id);
      if (!current) return { rowCount: 0, rows: [] };
      const g = statusGuard(s);
      if (g && current.status !== g) return { rowCount: 0, rows: [] };
      const n = neqGuard(s);
      if (n && current.status === n) return { rowCount: 0, rows: [] };
      if (fenceRefuses(s, params, current)) return { rowCount: 0, rows: [] };
      if (/NOT \(status IN \('unknown', 'rejected'\) AND siigo_credit_note_id IS NOT NULL\)/.test(s) && ["unknown", "rejected"].includes(current.status) && current.siigo_credit_note_id !== null) {
        return { rowCount: 0, rows: [] };
      }
      cn.delete(id);
      if (!s.includes("RETURNING")) return { rowCount: 1, rows: [] };
      // `RETURNING a, b, …` — the deleted row's columns, read from the SQL text.
      const cols = (s.match(/RETURNING\s+(.+)$/)?.[1] ?? "").split(",").map((c) => c.trim());
      const full = rowOf(id, current) as Record<string, unknown>;
      return { rowCount: 1, rows: [Object.fromEntries(cols.map((c) => [c, full[c]]))] };
    }
    if (s.startsWith("SELECT status FROM credit_note_claims")) {
      const r = cn.get(String(params[0]));
      return r ? { rowCount: 1, rows: [{ status: r.status }] } : { rowCount: 0, rows: [] };
    }
    // M.3 — why an admin release was refused (the in-flight age is real-Postgres territory: claimsConcurrency.pg).
    if (s.startsWith("SELECT status, floor(") && s.includes("FROM credit_note_claims WHERE provet_credit_note_id = $1")) {
      const r = cn.get(String(params[0]));
      return r ? { rowCount: 1, rows: [{ status: r.status, minutes_since_start: 0, in_flight: false }] } : { rowCount: 0, rows: [] };
    }
    if (s.startsWith("SELECT provet_credit_note_id") && s.includes("FROM credit_note_claims")) {
      if (s.includes("WHERE provet_credit_note_id = $1")) {
        if (race.hideExisting) return { rowCount: 0, rows: [] };
        const r = cn.get(String(params[0]));
        return r ? { rowCount: 1, rows: [rowOf(String(params[0]), r)] } : { rowCount: 0, rows: [] };
      }
      const n = neqGuard(s);
      const rows = [...cn.entries()].filter(([, r]) => !n || r.status !== n).map(([id, r]) => rowOf(id, r));
      return { rowCount: rows.length, rows };
    }
    throw new Error(`Unexpected SQL in test: ${s}`);
  });
  const releaseMock = vi.fn();
  return { queryMock, releaseMock, invoiceClaims, cn, log, race, paymentModes };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({ query: queryMock, connect: async () => ({ query: queryMock, release: releaseMock }) }),
}));

import {
  acquireCreditNoteClaim,
  closeCreditNoteClaim,
  creditNoteClaimConflictMessage,
  creditNoteDianOutcome,
  markCreditNoteResolved,
  markCreditNoteUnknown,
  releaseCreditNoteClaim,
  listOpenCreditNoteClaims,
  listCreditNoteClaims,
  releaseCreditNoteClaimAsAdmin,
  CreditNotePreconditionError,
  CreditNoteClaimConflictError,
  CreditNoteExceedsInvoiceError,
  type AcquireCreditNoteClaimInput,
} from "@/services/creditNoteClaims";
import { CreditModeInvoiceError } from "@/services/creditModeBlock";

const input = (over: Partial<AcquireCreditNoteClaimInput> = {}): AcquireCreditNoteClaimInput => ({
  provetCreditNoteId: "60",
  consultationId: "7",
  siigoInvoiceId: "GUID-50",
  dianReason: 1,
  idempotencyKey: "IDEMNC1",
  amountCents: 10000,
  invoiceTotalCents: 30000,
  actorUserId: null,
  ...over,
});

function seedCn(id: string, over: Partial<CnFake>) {
  cn.set(id, {
    original_consultation_id: "7",
    siigo_invoice_id: "GUID-50",
    status: "resolved",
    siigo_credit_note_id: null,
    dian_reason: 1,
    amount_cents: "0",
    claimed_at: new Date("2026-09-01T00:00:00Z"),
    resolved_at: null,
    last_error: null,
    idempotency_key: "K",
    claimed_us: "us-1",
    ...over,
  });
}

/** M.2b — the attempt a seeded claim was taken by (`seedCn`'s default identity). */
const att = (provetCreditNoteId: string, idempotencyKey = "K", claimedUs = "us-1") => ({ provetCreditNoteId, idempotencyKey, claimedUs });

beforeEach(() => {
  invoiceClaims.clear();
  cn.clear();
  log.length = 0;
  race.hideExisting = false;
  paymentModes.clear();
  queryMock.mockClear();
  releaseMock.mockClear();
  invoiceClaims.set("7", { status: "emitted", invoice_id: "GUID-50" });
});

describe("acquireCreditNoteClaim — the shared lock", () => {
  it("locks the invoice_claims row FOR UPDATE as the first statement of the transaction", async () => {
    await acquireCreditNoteClaim(input());
    const sqls = queryMock.mock.calls.map(([sql]) => String(sql).trim());
    expect(sqls[0]).toBe("BEGIN");
    expect(sqls[1]).toMatch(/^SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = \$1 FOR UPDATE$/);
    expect(sqls.at(-1)).toBe("COMMIT");
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("never writes to invoice_claims", async () => {
    await acquireCreditNoteClaim(input());
    for (const [sql] of queryMock.mock.calls) {
      expect(String(sql)).not.toMatch(/(UPDATE|INSERT INTO|DELETE FROM)\s+invoice_claims/);
    }
  });

  it("inserts a pending claim carrying the amount and the DIAN reason", async () => {
    await acquireCreditNoteClaim(input());
    expect(cn.get("60")).toMatchObject({ status: "pending", amount_cents: "10000", dian_reason: 1, siigo_invoice_id: "GUID-50" });
  });
});

describe("acquireCreditNoteClaim — precondition (design §3)", () => {
  it("no invoice claim at all → precondition 'emit the invoice first', and ROLLBACK", async () => {
    invoiceClaims.clear();
    const err = await acquireCreditNoteClaim(input()).catch((e) => e);
    expect(err).toBeInstanceOf(CreditNotePreconditionError);
    expect((err as CreditNotePreconditionError).reason).toBe("no_invoice");
    expect(err.message).toMatch(/Emita primero la factura/);
    expect(queryMock.mock.calls.map(([s]) => String(s).trim())).toContain("ROLLBACK");
    expect(cn.size).toBe(0);
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it("audit 2026-11-04 — a ROLLBACK that fails discards the client instead of returning it to the pool mid-transaction", async () => {
    invoiceClaims.clear();
    const original = queryMock.getMockImplementation()!;
    queryMock.mockImplementation(async (...args: Parameters<typeof original>) => {
      if (String(args[0]).trim() === "ROLLBACK") throw new Error("Connection terminated unexpectedly");
      return original(...args);
    });
    try {
      await expect(acquireCreditNoteClaim(input())).rejects.toBeInstanceOf(CreditNotePreconditionError);
    } finally {
      queryMock.mockImplementation(original);
    }
    expect(releaseMock).toHaveBeenCalledTimes(1);
    expect(releaseMock).toHaveBeenCalledWith(true);
  });

  it.each(["pending", "unknown", "annulling", "annulled"])("invoice claim '%s' → refused", async (status) => {
    invoiceClaims.set("7", { status, invoice_id: "GUID-50" });
    const err = await acquireCreditNoteClaim(input()).catch((e) => e);
    expect(err).toBeInstanceOf(CreditNotePreconditionError);
    expect((err as CreditNotePreconditionError).reason).toBe("invoice_not_emitted");
    expect(cn.size).toBe(0);
  });

  it("payload references a different invoice than the one this app emitted → refused", async () => {
    const err = await acquireCreditNoteClaim(input({ siigoInvoiceId: "GUID-OTHER" })).catch((e) => e);
    expect((err as CreditNotePreconditionError).reason).toBe("invoice_mismatch");
    expect(cn.size).toBe(0);
  });
});

describe("acquireCreditNoteClaim — idempotency", () => {
  it.each(["pending", "resolved", "unknown"])("an existing '%s' claim for the same Provet NC → conflict, row untouched", async (status) => {
    seedCn("60", { status, amount_cents: "10000" });
    const err = await acquireCreditNoteClaim(input()).catch((e) => e);
    expect(err).toBeInstanceOf(CreditNoteClaimConflictError);
    // Refused by the explicit read, which carries the existing claim for the 409 message.
    expect((err as CreditNoteClaimConflictError).claim?.status).toBe(status);
    expect(cn.get("60")?.status).toBe(status);
  });

  it("second line of defense: a row that appears after the read is still refused by the conditional ON CONFLICT", async () => {
    seedCn("60", { status: "resolved", amount_cents: "10000", siigo_credit_note_id: "NC-S-1" });
    race.hideExisting = true;
    const err = await acquireCreditNoteClaim(input()).catch((e) => e);
    expect(err).toBeInstanceOf(CreditNoteClaimConflictError);
    expect(cn.get("60")).toMatchObject({ status: "resolved", siigo_credit_note_id: "NC-S-1" });
    expect(queryMock.mock.calls.map(([q]) => String(q).trim())).toContain("ROLLBACK");
  });

  it("an 'annulled' claim is re-claimable (parity with invoice_claims)", async () => {
    seedCn("60", { status: "annulled", amount_cents: "10000" });
    await expect(acquireCreditNoteClaim(input())).resolves.toMatchObject({ provetCreditNoteId: "60", idempotencyKey: "IDEMNC1" });
    expect(cn.get("60")?.status).toBe("pending");
  });
});

describe("task 8.9 — attempt_by", () => {
  const STAFF_A = "11111111-1111-4111-8111-111111111111";
  const STAFF_B = "22222222-2222-4222-8222-222222222222";

  it("written by the same INSERT that takes the claim, as a bound parameter", async () => {
    await acquireCreditNoteClaim(input({ actorUserId: STAFF_A }));
    const [sql, params] = queryMock.mock.calls.find(([q]) => String(q).trim().startsWith("INSERT INTO credit_note_claims"))!;
    expect(sql).toMatch(/amount_cents, attempt_by\)\s*VALUES \(\$1, \$2, \$3, 'pending', \$4, \$5, \$6, \$7\)/);
    expect((params as unknown[])[6]).toBe(STAFF_A);
    expect(cn.get("60")).toMatchObject({ status: "pending", attempt_by: STAFF_A });
  });

  it("null (shared login / system) is written as NULL", async () => {
    await acquireCreditNoteClaim(input({ actorUserId: null }));
    expect(cn.get("60")?.attempt_by).toBeNull();
  });

  it("a re-claim after 'annulled' is a new attempt: overwrites attempt_by", async () => {
    seedCn("60", { status: "annulled", amount_cents: "10000", attempt_by: STAFF_A });
    await acquireCreditNoteClaim(input({ actorUserId: STAFF_B }));
    expect(cn.get("60")).toMatchObject({ status: "pending", attempt_by: STAFF_B });
  });

  it("a re-claim by a shared login clears the previous owner (NULL, never the old id)", async () => {
    seedCn("60", { status: "annulled", amount_cents: "10000", attempt_by: STAFF_A });
    await acquireCreditNoteClaim(input({ actorUserId: null }));
    expect(cn.get("60")?.attempt_by).toBeNull();
  });

  it("a lost claim never touches the holder's attempt_by", async () => {
    seedCn("60", { status: "resolved", amount_cents: "10000", attempt_by: STAFF_A });
    race.hideExisting = true;
    await expect(acquireCreditNoteClaim(input({ actorUserId: STAFF_B }))).rejects.toBeInstanceOf(CreditNoteClaimConflictError);
    expect(cn.get("60")?.attempt_by).toBe(STAFF_A);
  });

});

describe("acquireCreditNoteClaim — cumulative cap per invoice", () => {
  it("prior active credit + this one > invoice total → refused", async () => {
    seedCn("61", { status: "resolved", amount_cents: "25000" });
    const err = await acquireCreditNoteClaim(input({ amountCents: 10000, invoiceTotalCents: 30000 })).catch((e) => e);
    expect(err).toBeInstanceOf(CreditNoteExceedsInvoiceError);
    expect(cn.has("60")).toBe(false);
  });

  it("exactly reaching the invoice total is allowed", async () => {
    seedCn("61", { status: "resolved", amount_cents: "20000" });
    await expect(acquireCreditNoteClaim(input({ amountCents: 10000, invoiceTotalCents: 30000 }))).resolves.toMatchObject({ provetCreditNoteId: "60", idempotencyKey: "IDEMNC1" });
  });

  it.each(["pending", "unknown"])("a '%s' prior claim also counts — it may exist in Siigo", async (status) => {
    seedCn("61", { status, amount_cents: "25000" });
    await expect(acquireCreditNoteClaim(input())).rejects.toBeInstanceOf(CreditNoteExceedsInvoiceError);
  });

  it("credit against ANOTHER invoice does not count", async () => {
    seedCn("61", { status: "resolved", amount_cents: "25000", siigo_invoice_id: "GUID-OLD" });
    await expect(acquireCreditNoteClaim(input())).resolves.toMatchObject({ provetCreditNoteId: "60", idempotencyKey: "IDEMNC1" });
  });

  it("task 4.10 — a 'rejected' prior claim does not count: the DIAN credited nothing", async () => {
    seedCn("61", { status: "rejected", amount_cents: "25000" });
    await expect(acquireCreditNoteClaim(input())).resolves.toMatchObject({ provetCreditNoteId: "60", idempotencyKey: "IDEMNC1" });
  });

  it("an annulled prior claim does not count", async () => {
    seedCn("61", { status: "annulled", amount_cents: "25000" });
    await expect(acquireCreditNoteClaim(input())).resolves.toMatchObject({ provetCreditNoteId: "60", idempotencyKey: "IDEMNC1" });
  });

  it("rejects a non-positive or fractional amount before touching the database", async () => {
    await expect(acquireCreditNoteClaim(input({ amountCents: 0 }))).rejects.toThrow();
    await expect(acquireCreditNoteClaim(input({ amountCents: 10.5 }))).rejects.toThrow();
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe("resolution", () => {
  it("markCreditNoteResolved: pending → resolved with the Siigo id; never rewrites a non-pending row", async () => {
    seedCn("60", { status: "pending" });
    await markCreditNoteResolved(att("60"), "NC-SIIGO-1");
    expect(cn.get("60")).toMatchObject({ status: "resolved", siigo_credit_note_id: "NC-SIIGO-1" });
    seedCn("62", { status: "unknown" });
    await markCreditNoteResolved(att("62"), "X");
    expect(cn.get("62")?.status).toBe("unknown");
  });

  it("markCreditNoteUnknown: pending → unknown with the reason", async () => {
    seedCn("60", { status: "pending" });
    await markCreditNoteUnknown(att("60"), "timeout");
    expect(cn.get("60")).toMatchObject({ status: "unknown", last_error: "timeout" });
  });

  it("releaseCreditNoteClaim deletes ONLY a pending claim", async () => {
    seedCn("60", { status: "pending" });
    await releaseCreditNoteClaim(att("60"));
    expect(cn.has("60")).toBe(false);
    seedCn("61", { status: "resolved" });
    await releaseCreditNoteClaim(att("61"));
    expect(cn.has("61")).toBe(true);
  });
});

// M.2b (§16.3-A) — every post-Siigo write of a partial credit note is fenced on the attempt `acquireCreditNoteClaim` returned.
describe("partial credit-note attempt fence (M.2b)", () => {
  const doc = { siigoCreditNoteId: "NC-S-1", siigoInvoiceId: "GUID-50", creditNoteStatus: "Accepted" };

  it("acquireCreditNoteClaim returns the identity Postgres stored: key + claimed_at in µs", async () => {
    const attempt = await acquireCreditNoteClaim(input());
    expect(attempt).toEqual({ provetCreditNoteId: "60", idempotencyKey: "IDEMNC1", claimedUs: cn.get("60")?.claimed_us });
    const [sql] = queryMock.mock.calls.find(([q]) => String(q).includes("INSERT INTO credit_note_claims"))!;
    expect(sql).toMatch(/RETURNING \(extract\(epoch FROM claimed_at\) \* 1000000\)::bigint::text AS claimed_us/);
  });

  it("every writer filters id + key + µs, in that order, then the status", async () => {
    seedCn("60", { status: "pending" });
    await markCreditNoteUnknown(att("60"), "timeout");
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toMatch(
      /WHERE provet_credit_note_id = \$1 AND idempotency_key = \$2 AND \(extract\(epoch FROM claimed_at\) \* 1000000\)::bigint = \$3::bigint AND status = 'pending'/,
    );
    expect(params).toEqual(["60", "K", "us-1", "timeout"]);
  });

  it.each([
    ["another device's claim (key and µs differ)", att("60", "OTRA", "us-2")],
    ["the attempt's own retry (same key, new µs)", att("60", "K", "us-2")],
  ])("leaves %s alone: no close, no unknown, no delete", async (_label, stale) => {
    seedCn("60", { status: "pending" });
    expect(await closeCreditNoteClaim(stale, doc)).toBe(false);
    expect(await closeCreditNoteClaim(stale, { ...doc, creditNoteStatus: "Rejected" })).toBe(false);
    expect(await markCreditNoteUnknown(stale, "timeout")).toBe(false);
    expect(await releaseCreditNoteClaim(stale)).toBe(false);
    expect(cn.get("60")).toMatchObject({ status: "pending", siigo_credit_note_id: null, last_error: null });
  });

  it("the attempt's own close is idempotent; another state or document misses", async () => {
    seedCn("60", { status: "pending" });
    expect(await closeCreditNoteClaim(att("60"), doc)).toBe(true);
    expect(await closeCreditNoteClaim(att("60"), doc)).toBe(true);
    expect(await closeCreditNoteClaim(att("60"), { ...doc, creditNoteStatus: "Rejected" })).toBe(false);
    expect(await closeCreditNoteClaim(att("60"), { ...doc, siigoCreditNoteId: "NC-OTRA" })).toBe(false);
    expect(await markCreditNoteUnknown(att("60"), "tarde")).toBe(false);
    expect(await releaseCreditNoteClaim(att("60"))).toBe(false);
    expect(cn.get("60")).toMatchObject({ status: "resolved", siigo_credit_note_id: "NC-S-1", last_error: null });
  });
});

describe("task 4.10 — closeCreditNoteClaim: only a DIAN-Accepted credit note is resolved", () => {
  const close = (status: string | undefined) =>
    closeCreditNoteClaim(att("60"), { siigoCreditNoteId: "NC-S-1", siigoInvoiceId: "GUID-50", creditNoteStatus: status });

  it.each([
    ["Accepted", "accepted"],
    ["Rejected", "rejected"],
    ["Draft", "unconfirmed"],
    [undefined, "unconfirmed"],
    ["", "unconfirmed"],
    ["accepted", "unconfirmed"],
    ["Something new", "unconfirmed"],
  ] as const)("creditNoteDianOutcome(%j) → %s", (status, expected) => {
    expect(creditNoteDianOutcome(status)).toBe(expected);
  });

  it("Accepted → resolved with the Siigo id and no error (same as before 4.10)", async () => {
    seedCn("60", { status: "pending", amount_cents: "10000" });
    expect(await close("Accepted")).toBe(true);
    expect(cn.get("60")).toMatchObject({ status: "resolved", siigo_credit_note_id: "NC-S-1", last_error: null });
  });

  it("Rejected → rejected (not resolved), pinned to the rejected document, reason for the queue and the admin", async () => {
    seedCn("60", { status: "pending", amount_cents: "10000" });
    expect(await close("Rejected")).toBe(true);
    const row = cn.get("60")!;
    expect(row.status).toBe("rejected");
    expect(row.siigo_credit_note_id).toBe("NC-S-1");
    expect(row.last_error).toContain("La DIAN rechazó la nota crédito NC-S-1 sobre la factura GUID-50");
    expect(row.last_error).toContain("Corríjala y reenvíela en Siigo Nube");
    expect(row.last_error!.length).toBeLessThanOrEqual(500);
  });

  it.each(["Draft", undefined, "Pending"])("%j → unknown: may be declared, so it keeps counting and blocking", async (status) => {
    seedCn("60", { status: "pending", amount_cents: "10000" });
    expect(await close(status)).toBe(true);
    expect(cn.get("60")).toMatchObject({ status: "unknown", siigo_credit_note_id: "NC-S-1" });
    expect(cn.get("60")!.last_error).toContain("Siigo no confirmó que la DIAN aceptara la nota crédito NC-S-1");
    expect(cn.get("60")!.last_error).toContain(
      status === "Pending" ? "estado: Pending" : status === "Draft" ? "estado: Draft o sin estado de la DIAN" : "estado: sin estado",
    );
  });

  it.each(["Accepted", "Rejected", "Draft"])("%s: never rewrites a claim that is no longer pending", async (status) => {
    seedCn("60", { status: "unknown", last_error: "timeout" });
    expect(await close(status)).toBe(false);
    expect(cn.get("60")).toMatchObject({ status: "unknown", last_error: "timeout" });
  });

  it("Rejected: out of the cap for the next partial credit note on the same invoice", async () => {
    seedCn("61", { status: "pending", amount_cents: "25000" });
    await closeCreditNoteClaim(att("61"), { siigoCreditNoteId: "NC-S-0", siigoInvoiceId: "GUID-50", creditNoteStatus: "Rejected" });
    await expect(acquireCreditNoteClaim(input({ amountCents: 10000, invoiceTotalCents: 30000 }))).resolves.toMatchObject({ provetCreditNoteId: "60", idempotencyKey: "IDEMNC1" });
  });

  it("Draft: still in the cap — in doubt, the direction that cannot over-credit", async () => {
    seedCn("61", { status: "pending", amount_cents: "25000" });
    await closeCreditNoteClaim(att("61"), { siigoCreditNoteId: "NC-S-0", siigoInvoiceId: "GUID-50", creditNoteStatus: "Draft" });
    await expect(acquireCreditNoteClaim(input({ amountCents: 10000, invoiceTotalCents: 30000 }))).rejects.toBeInstanceOf(CreditNoteExceedsInvoiceError);
  });

  it("Rejected: a retry of the SAME Provet credit note is a 409 with the reason, nothing written", async () => {
    seedCn("60", { status: "pending", amount_cents: "10000" });
    await close("Rejected");
    const err = await acquireCreditNoteClaim(input()).catch((e) => e);
    expect(err).toBeInstanceOf(CreditNoteClaimConflictError);
    expect(err.message).toContain("La DIAN rechazó la nota crédito NC-S-1");
    expect(err.message).toContain("No se emitió una segunda.");
    expect(cn.get("60")?.status).toBe("rejected");
  });

  it("Draft: a retry is a 409 that shows the known document and the reason, not 'resultado incierto'", async () => {
    seedCn("60", { status: "pending", amount_cents: "10000" });
    await close("Draft");
    const err = await acquireCreditNoteClaim(input()).catch((e) => e);
    expect(err).toBeInstanceOf(CreditNoteClaimConflictError);
    expect(err.message).toContain("Siigo no confirmó que la DIAN aceptara la nota crédito NC-S-1");
    expect(err.message).not.toContain("resultado incierto");
  });

  it("conflict message for a rejected claim without last_error still says what happened", () => {
    const claim = {
      provetCreditNoteId: "60", originalConsultationId: "7", siigoInvoiceId: "GUID-50", status: "rejected" as const,
      siigoCreditNoteId: "NC-S-1", dianReason: 1, amountCents: 100, claimedAt: new Date(), resolvedAt: null, lastError: null,
    };
    expect(creditNoteClaimConflictMessage(claim, "60")).toMatch(/La DIAN rechazó la nota crédito de Provet #60.*No se emitió una segunda\./);
  });
});

describe("admin", () => {
  it("listOpenCreditNoteClaims excludes resolved, lists rejected; bigint amount parsed to number", async () => {
    seedCn("60", { status: "resolved", amount_cents: "100" });
    seedCn("61", { status: "unknown", amount_cents: "2500" });
    seedCn("62", { status: "rejected", amount_cents: "300" });
    const open = await listOpenCreditNoteClaims();
    expect(open.map((c) => c.provetCreditNoteId)).toEqual(["61", "62"]);
    expect(open[0].amountCents).toBe(2500);
  });

  it("listCreditNoteClaims returns every claim", async () => {
    seedCn("60", { status: "resolved" });
    seedCn("61", { status: "pending" });
    expect((await listCreditNoteClaims()).length).toBe(2);
  });

  it("releaseCreditNoteClaimAsAdmin refuses a resolved claim — it is the only record a DIAN document exists", async () => {
    seedCn("60", { status: "resolved", siigo_credit_note_id: "NC-S-0" });
    expect(await releaseCreditNoteClaimAsAdmin("60")).toEqual({ outcome: "refused_resolved" });
    expect(cn.has("60")).toBe(true);
    seedCn("61", { status: "unknown" });
    expect(await releaseCreditNoteClaimAsAdmin("61")).toEqual({
      outcome: "released", previous: { status: "unknown", siigoCreditNoteId: null, originalConsultationId: "7" },
    });
    seedCn("62", { status: "rejected", siigo_credit_note_id: null });
    expect(await releaseCreditNoteClaimAsAdmin("62")).toEqual({
      outcome: "released", previous: { status: "rejected", siigoCreditNoteId: null, originalConsultationId: "7" },
    });
  });

  it("task 11.9b — a `rejected` pinned to a Siigo document is refused: the clinic may resend it from Siigo Nube", async () => {
    seedCn("60", { status: "pending", amount_cents: "10000" });
    await closeCreditNoteClaim(att("60"), { siigoCreditNoteId: "NC-S-1", siigoInvoiceId: "GUID-50", creditNoteStatus: "Rejected" });
    expect(cn.get("60")?.status).toBe("rejected");
    expect(await releaseCreditNoteClaimAsAdmin("60")).toEqual({ outcome: "refused_resolved" });
    expect(cn.get("60")).toMatchObject({ status: "rejected", siigo_credit_note_id: "NC-S-1" });
  });

  it("task 3.6 — returns what the deleted row held, read by the DELETE itself", async () => {
    seedCn("60", { status: "pending", original_consultation_id: "C-9" });
    queryMock.mockClear();
    expect(await releaseCreditNoteClaimAsAdmin("60")).toEqual({
      outcome: "released", previous: { status: "pending", siigoCreditNoteId: null, originalConsultationId: "C-9" },
    });
    expect(queryMock.mock.calls[0][0]).toContain("RETURNING status, siigo_credit_note_id, original_consultation_id");
    expect(queryMock).toHaveBeenCalledTimes(1); // no read before or after: the RETURNING is the state that was deleted
  });

  it("task 4.10 — an `unknown` pinned to a Siigo document is refused like a resolved one: the document exists", async () => {
    seedCn("60", { status: "pending", amount_cents: "10000" });
    await closeCreditNoteClaim(att("60"), { siigoCreditNoteId: "NC-S-1", siigoInvoiceId: "GUID-50", creditNoteStatus: "Draft" });
    expect(await releaseCreditNoteClaimAsAdmin("60")).toEqual({ outcome: "refused_resolved" });
    expect(cn.get("60")?.status).toBe("unknown");
    expect(await releaseCreditNoteClaimAsAdmin("nope")).toEqual({ outcome: "not_found" });
  });
});

describe("P4/A2 T4 — acquireCreditNoteClaim and the credit-mode block", () => {
  it("reads the claimed invoice's mode after the preconditions, before any credit_note_claims statement", async () => {
    await acquireCreditNoteClaim(input());
    const sqls = queryMock.mock.calls.map(([sql]) => String(sql).trim());
    const lockAt = sqls.findIndex((q) => q.startsWith("SELECT status, invoice_id FROM invoice_claims"));
    const modeAt = sqls.findIndex((q) => q.startsWith("SELECT payment_mode FROM invoices"));
    const firstCn = sqls.findIndex((q) => q.includes("credit_note_claims"));
    expect(modeAt).toBeGreaterThan(lockAt);
    expect(firstCn).toBeGreaterThan(modeAt);
    expect(queryMock.mock.calls[modeAt][1]).toEqual(["GUID-50"]);
  });

  it.each([
    ["credito", "credit"],
    [null, "unknown"],
    ["no-row", "unknown"],
  ] as const)("mode %s → CreditModeInvoiceError(%s), nothing inserted, ROLLBACK", async (mode, reason) => {
    paymentModes.set("GUID-50", mode);
    const err = await acquireCreditNoteClaim(input()).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CreditModeInvoiceError);
    expect((err as CreditModeInvoiceError).reason).toBe(reason);
    expect(cn.size).toBe(0);
    expect(queryMock.mock.calls.map(([sql]) => String(sql).trim())).toContain("ROLLBACK");
  });

  it("a precondition failure keeps its own answer: the mode is not read", async () => {
    invoiceClaims.set("7", { status: "annulling", invoice_id: "GUID-50" });
    paymentModes.set("GUID-50", "credito");
    await expect(acquireCreditNoteClaim(input())).rejects.toBeInstanceOf(CreditNotePreconditionError);
    expect(queryMock.mock.calls.some(([sql]) => String(sql).includes("payment_mode"))).toBe(false);
  });
});
