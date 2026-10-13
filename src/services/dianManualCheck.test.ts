import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DianLease } from "@/services/dianStatusStore";

/**
 * Task 11.12 — one row's «Consultar DIAN». The pool is a fake that answers by
 * SQL shape; the refresh pass (11.8) is a fake that records what it was given
 * and asks for the injected lease like the real one (only with time to read).
 * The lease's SQL ran against Postgres 16 (docs/AUDIT_REPORT.md §10.3, 11.12).
 */

const { db, pass } = vi.hoisted(() => ({
  db: {
    lease: [] as Record<string, unknown>[],
    state: [] as Record<string, unknown>[],
    entry: [] as Record<string, unknown>[],
    calls: [] as { sql: string; params: unknown[] }[],
    stateError: null as Error | null,
    entryError: null as Error | null,
  },
  pass: {
    options: [] as Record<string, unknown>[],
    leased: [] as DianLease[][],
    takesLease: true,
    summary: { checked: 1, accepted: 0, rejected: 0, unresolved: 1, siigoRequests: 1, stop: null } as Record<string, unknown>,
  },
}));

vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: vi.fn(async (sql: string, params: unknown[]) => {
      db.calls.push({ sql, params });
      if (sql.trim().startsWith("UPDATE invoices AS i")) return { rows: db.lease, rowCount: db.lease.length };
      if (sql.includes("AS recent")) {
        if (db.stateError) throw db.stateError;
        return { rows: db.state, rowCount: db.state.length };
      }
      if (db.entryError) throw db.entryError;
      return { rows: db.entry, rowCount: db.entry.length };
    }),
  }),
}));

vi.mock("@/services/dianRefresher", () => ({
  runDianRefresh: vi.fn(async (options: Record<string, unknown>, deps: { lease: (n: number) => Promise<DianLease[]> }) => {
    pass.options.push(options);
    if (pass.takesLease) pass.leased.push(await deps.lease(1));
    return pass.summary;
  }),
}));

import { checkDianDocument, DIAN_MANUAL_THROTTLE_MS, MANUAL_DIAN_MAX_REQUESTS } from "./dianManualCheck";
import { runDianRefresh } from "@/services/dianRefresher";

const deps = { getSiigo: vi.fn(), deadline: { remainingMs: () => 50_000, expired: () => false } };
const leaseRow = { invoice_id: "A", document_kind: "invoice", target_invoice_id: null, status: "Draft", emitted_at: new Date("2026-10-06T10:00:00Z"), dian_status_changed_at: null, has_errors: false, checked_us: "200", previous_us: "100" };
const entryRow = {
  invoice_id: "A", invoice_number: "FV-1", cufe: "", status: "Draft", consultation_id: "7", payment_method: "Efectivo", observations: null,
  emitted_at: new Date("2026-10-06T10:00:00Z"), patient_name: null, form_snapshot: null, created_at: new Date("2026-10-06T10:00:00Z"),
  stamp_requested: true, document_kind: "invoice", target_invoice_id: null, dian_status_raw: "Draft", dian_checked_at: new Date("2026-10-06T10:05:00Z"), dian_errors: null,
};
const state = (over: Record<string, unknown> = {}) => [{ ...entryRow, recent: false, ...over }];
const leaseSql = () => db.calls.find((c) => c.sql.trim().startsWith("UPDATE invoices AS i"))!;
const classified = () => db.calls.some((c) => c.sql.includes("AS recent"));

beforeEach(() => {
  Object.assign(db, { lease: [], state: [], entry: [entryRow], calls: [], stateError: null, entryError: null });
  Object.assign(pass, { options: [], leased: [], takesLease: true, summary: { checked: 1, accepted: 0, rejected: 0, unresolved: 1, siigoRequests: 1, stop: null } });
  vi.mocked(runDianRefresh).mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("checkDianDocument — the lease", () => {
  it("leases exactly this row, behind the 60 s window, stamping it like the pass's lease", async () => {
    db.lease = [leaseRow];
    await checkDianDocument({ documentId: "A", actor: "employee" }, deps);
    const { sql, params } = leaseSql();
    expect(params).toEqual(["A", false, DIAN_MANUAL_THROTTLE_MS]);
    expect(DIAN_MANUAL_THROTTLE_MS).toBe(60_000);
    expect(sql).toMatch(/SET dian_checked_at = now\(\), dian_check_count = LEAST\(i\.dian_check_count \+ 1, 32767\)/);
    // Gate repeated inside (picked, locked) and outside (re-checked after a wait).
    for (const p of ["", "i\\."]) {
      expect(sql).toMatch(new RegExp(`${p}invoice_id = \\$1 AND ${p}status IN \\('Draft', 'Rejected'\\)`));
      expect(sql).toMatch(new RegExp(`\\$2::boolean OR ${p}stamp_requested IS TRUE`));
      expect(sql).toMatch(new RegExp(`${p}dian_checked_at IS NULL OR ${p}dian_checked_at <= now\\(\\) - \\$3::bigint`));
      expect(sql).toMatch(new RegExp(`${p}document_kind IN \\('invoice', 'credit_note', 'partial_credit_note'\\)`));
    }
    expect(sql).toMatch(/FOR UPDATE\)/);
    expect(sql).not.toMatch(/SKIP LOCKED/);
  });

  it("an admin forces the stamp gate ($2 = true); an employee never does", async () => {
    db.lease = [leaseRow];
    await checkDianDocument({ documentId: "A", actor: "admin" }, deps);
    expect(leaseSql().params[1]).toBe(true);
  });

  it("the pass leases through it: trigger manual, the session's role, ≤ 2 Siigo GETs, 1 document", async () => {
    db.lease = [leaseRow];
    const out = await checkDianDocument({ documentId: "A", actor: "employee" }, deps);
    expect(pass.options[0]).toEqual({
      trigger: "manual",
      actor: "employee",
      actorUserId: null,
      maxSiigoRequests: MANUAL_DIAN_MAX_REQUESTS,
      maxDocs: 1,
      rateLimitWait: true,
    });
    expect(MANUAL_DIAN_MAX_REQUESTS).toBe(2);
    expect(vi.mocked(runDianRefresh).mock.calls[0][1]).toMatchObject({ getSiigo: deps.getSiigo, deadline: deps.deadline });
    expect(pass.leased[0]).toEqual([expect.objectContaining({ invoiceId: "A", token: { checkedUs: "200", previousUs: "100" } })]);
    expect(out).toMatchObject({ result: "checked", summary: pass.summary, entry: expect.objectContaining({ invoiceId: "A", status: "Draft" }) });
    expect(classified()).toBe(false);
  });

  it("the pass never leased (too little time) → its summary; nothing stamped, nothing classified", async () => {
    pass.takesLease = false;
    pass.summary = { checked: 0, accepted: 0, rejected: 0, unresolved: 0, siigoRequests: 0, stop: "deadline" };
    await expect(checkDianDocument({ documentId: "A", actor: "employee" }, deps)).resolves.toMatchObject({ result: "checked", summary: { stop: "deadline" } });
    expect(db.calls.some((c) => c.sql.trim().startsWith("UPDATE invoices AS i"))).toBe(false);
    expect(classified()).toBe(false);
  });

  it("the re-read of the row fails → still `checked`, entry null (the history poll brings it)", async () => {
    db.lease = [leaseRow];
    db.entryError = new Error("db down");
    await expect(checkDianDocument({ documentId: "A", actor: "employee" }, deps)).resolves.toMatchObject({ result: "checked", entry: null });
  });

  it("the classification cannot reach the database → throws (the route answers 503)", async () => {
    db.stateError = new Error("db down");
    await expect(checkDianDocument({ documentId: "A", actor: "employee" }, deps)).rejects.toThrow("db down");
  });
});

describe("checkDianDocument — nothing leased: why (one read of the row)", () => {
  const classify = async (rows: Record<string, unknown>[], actor: "admin" | "employee" = "employee") => {
    db.state = rows;
    const out = await checkDianDocument({ documentId: "A", actor }, deps);
    expect(pass.leased).toEqual([[]]);
    expect(db.calls.filter((c) => !c.sql.includes("AS recent") && !c.sql.trim().startsWith("UPDATE"))).toEqual([]);
    return out;
  };

  it("no row → not_found", async () => {
    await expect(classify([])).resolves.toEqual({ result: "not_found" });
  });

  it.each(["Accepted", "Annulled"])("%s → not_applicable settled, even read just now", async (status) => {
    await expect(classify(state({ status, recent: true }))).resolves.toEqual({ result: "not_applicable", reason: "settled" });
  });

  it("legacy row without document_kind → unknown_kind, for an admin too", async () => {
    await expect(classify(state({ document_kind: null }), "admin")).resolves.toEqual({ result: "not_applicable", reason: "unknown_kind" });
  });

  it.each([null, false])("stamp_requested %s → stamp_not_requested for an employee", async (flag) => {
    await expect(classify(state({ stamp_requested: flag }))).resolves.toEqual({ result: "not_applicable", reason: "stamp_not_requested" });
  });

  it("read in the last 60 s → throttled with the row as it is", async () => {
    await expect(classify(state({ recent: true }))).resolves.toMatchObject({ result: "throttled", entry: expect.objectContaining({ invoiceId: "A", status: "Draft" }) });
    const read = db.calls.find((c) => c.sql.includes("AS recent"))!;
    expect(read.params).toEqual(["A", DIAN_MANUAL_THROTTLE_MS]);
  });

  it("an admin's forced row read in the window → throttled, not stamp_not_requested", async () => {
    await expect(classify(state({ stamp_requested: null, recent: true }), "admin")).resolves.toMatchObject({ result: "throttled" });
  });

  it("passes every gate, not read in the window, yet not leased (moved under the click) → busy, never «read a minute ago»", async () => {
    await expect(classify(state())).resolves.toEqual({ result: "busy" });
  });
});
