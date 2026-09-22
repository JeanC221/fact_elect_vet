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
}

const { queryMock, releaseMock, invoiceClaims, cn, log, race } = vi.hoisted(() => {
  /** When set, the FOR UPDATE read of credit_note_claims misses a row committed concurrently. */
  const race = { hideExisting: false };
  const invoiceClaims = new Map<string, InvoiceClaimFake>();
  const cn = new Map<string, CnFake>();
  const log: string[] = [];

  const rowOf = (id: string, r: CnFake) => ({ provet_credit_note_id: id, ...r });
  const statusGuard = (sql: string) => sql.match(/AND\s+status\s*=\s*'(\w+)'/)?.[1] ?? null;
  const neqGuard = (sql: string) => sql.match(/status\s*<>\s*'(\w+)'/)?.[1] ?? null;

  const queryMock = vi.fn(async (sql: string, params: unknown[] = []) => {
    const s = sql.trim();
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
      cn.set(id, {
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
      return { rowCount: 1, rows: [{ provet_credit_note_id: id }] };
    }
    if (s.startsWith("UPDATE credit_note_claims")) {
      const id = String(params[0]);
      const current = cn.get(id);
      if (!current) return { rowCount: 0, rows: [] };
      const g = statusGuard(s);
      if (g && current.status !== g) return { rowCount: 0, rows: [] };
      const set = s.match(/SET status = '(\w+)'/)?.[1];
      const next = { ...current };
      if (set) next.status = set;
      if (s.includes("siigo_credit_note_id = $2")) next.siigo_credit_note_id = String(params[1]);
      if (s.includes("last_error = $2")) next.last_error = String(params[1]);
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
      cn.delete(id);
      return { rowCount: 1, rows: s.includes("RETURNING") ? [{ provet_credit_note_id: id }] : [] };
    }
    if (s.startsWith("SELECT status FROM credit_note_claims")) {
      const r = cn.get(String(params[0]));
      return r ? { rowCount: 1, rows: [{ status: r.status }] } : { rowCount: 0, rows: [] };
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
  return { queryMock, releaseMock, invoiceClaims, cn, log, race };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({ query: queryMock, connect: async () => ({ query: queryMock, release: releaseMock }) }),
}));

import {
  acquireCreditNoteClaim,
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

const input = (over: Partial<AcquireCreditNoteClaimInput> = {}): AcquireCreditNoteClaimInput => ({
  provetCreditNoteId: "60",
  consultationId: "7",
  siigoInvoiceId: "GUID-50",
  dianReason: 1,
  idempotencyKey: "IDEMNC1",
  amountCents: 10000,
  invoiceTotalCents: 30000,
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
    ...over,
  });
}

beforeEach(() => {
  invoiceClaims.clear();
  cn.clear();
  log.length = 0;
  race.hideExisting = false;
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
    await expect(acquireCreditNoteClaim(input())).resolves.toBeUndefined();
    expect(cn.get("60")?.status).toBe("pending");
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
    await expect(acquireCreditNoteClaim(input({ amountCents: 10000, invoiceTotalCents: 30000 }))).resolves.toBeUndefined();
  });

  it.each(["pending", "unknown"])("a '%s' prior claim also counts — it may exist in Siigo", async (status) => {
    seedCn("61", { status, amount_cents: "25000" });
    await expect(acquireCreditNoteClaim(input())).rejects.toBeInstanceOf(CreditNoteExceedsInvoiceError);
  });

  it("credit against ANOTHER invoice does not count", async () => {
    seedCn("61", { status: "resolved", amount_cents: "25000", siigo_invoice_id: "GUID-OLD" });
    await expect(acquireCreditNoteClaim(input())).resolves.toBeUndefined();
  });

  it("an annulled prior claim does not count", async () => {
    seedCn("61", { status: "annulled", amount_cents: "25000" });
    await expect(acquireCreditNoteClaim(input())).resolves.toBeUndefined();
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
    await markCreditNoteResolved("60", "NC-SIIGO-1");
    expect(cn.get("60")).toMatchObject({ status: "resolved", siigo_credit_note_id: "NC-SIIGO-1" });
    seedCn("62", { status: "unknown" });
    await markCreditNoteResolved("62", "X");
    expect(cn.get("62")?.status).toBe("unknown");
  });

  it("markCreditNoteUnknown: pending → unknown with the reason", async () => {
    seedCn("60", { status: "pending" });
    await markCreditNoteUnknown("60", "timeout");
    expect(cn.get("60")).toMatchObject({ status: "unknown", last_error: "timeout" });
  });

  it("releaseCreditNoteClaim deletes ONLY a pending claim", async () => {
    seedCn("60", { status: "pending" });
    await releaseCreditNoteClaim("60");
    expect(cn.has("60")).toBe(false);
    seedCn("61", { status: "resolved" });
    await releaseCreditNoteClaim("61");
    expect(cn.has("61")).toBe(true);
  });
});

describe("admin", () => {
  it("listOpenCreditNoteClaims excludes resolved; bigint amount parsed to number", async () => {
    seedCn("60", { status: "resolved", amount_cents: "100" });
    seedCn("61", { status: "unknown", amount_cents: "2500" });
    const open = await listOpenCreditNoteClaims();
    expect(open.map((c) => c.provetCreditNoteId)).toEqual(["61"]);
    expect(open[0].amountCents).toBe(2500);
  });

  it("listCreditNoteClaims returns every claim", async () => {
    seedCn("60", { status: "resolved" });
    seedCn("61", { status: "pending" });
    expect((await listCreditNoteClaims()).length).toBe(2);
  });

  it("releaseCreditNoteClaimAsAdmin refuses a resolved claim — it is the only record a DIAN document exists", async () => {
    seedCn("60", { status: "resolved" });
    expect(await releaseCreditNoteClaimAsAdmin("60")).toBe("refused_resolved");
    expect(cn.has("60")).toBe(true);
    seedCn("61", { status: "unknown" });
    expect(await releaseCreditNoteClaimAsAdmin("61")).toBe("released");
    expect(await releaseCreditNoteClaimAsAdmin("nope")).toBe("not_found");
  });
});
