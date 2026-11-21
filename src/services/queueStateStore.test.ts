import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Task 5.4 — the queue cross. The SQL itself (B3, B7, B9, expired/foreign/own
 * lock) was run against a real Postgres 16 with the 5.1 DDL and 6.1's
 * `invoice_claims` (`docs/AUDIT_REPORT.md` §9.3, 5.4); here a fake pool pins
 * the contract: one SELECT for N ids, `text[]` parameters, a server-side
 * bound, typed errors, and
 * raw rows mapped 1:1 into `queueRowState`'s inputs.
 */

const { queryMock, clientLog, poolQuery, connectMock } = vi.hoisted(() => {
  /** The cross itself (the only parameterised statement). */
  const queryMock = vi.fn();
  /** Every statement the client sent, in order, and how it was released. */
  const clientLog = { sql: [] as string[], released: [] as unknown[] };
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      clientLog.sql.push(sql.split("\n")[0]);
      if (params) return queryMock(sql, params);
      return { rows: [] };
    },
    release: (broken?: unknown) => clientLog.released.push(broken),
  };
  const connectMock = vi.fn(async () => client);
  /** Must stay unused: a bare `pool.query` has no server-side bound. */
  const poolQuery = vi.fn();
  return { queryMock, clientLog, poolQuery, connectMock };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({ query: poolQuery, connect: connectMock }),
}));

import { createDeadline, type Deadline } from "@/services/httpTimeout";
import { queueRowState } from "@/mappers/queueState";
import {
  readQueueState,
  QueueStateReadError,
  QUEUE_STATE_SQL,
  QUEUE_STATE_TIMEOUT_MS,
} from "./queueStateStore";

const DEVICE = "0123456789abcdef0123456789abcdef";
const SERVER_NOW = new Date("2026-10-05T15:00:00.000Z");

const fixedDeadline = (ms: number): Deadline => ({ remainingMs: () => ms, expired: () => ms <= 0 });

/** A row as `pg` returns it: no claim, no history, no lock. */
function raw(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    server_now: SERVER_NOW,
    has_claim: false,
    status: null,
    invoice_id: null,
    last_error: null,
    attempt_started_at: null,
    has_rows: false,
    claim_row_status: null,
    attempt_same_user: false,
    lock_same_user: false,
    editing_role: null,
    editing_since: null,
    editing_until: null,
    mine: false,
    has_settings: true,
    billing_start_at: null,
    ...extra,
  };
}

/** Answers with one raw row per requested id, overridden by `byId`. */
function answer(byId: Record<string, Record<string, unknown>> = {}) {
  queryMock.mockImplementation(async (_sql: string, params: unknown[]) => ({
    rows: (params[0] as string[]).map((id) => raw(id, byId[id])),
  }));
}

beforeEach(() => {
  queryMock.mockReset();
  poolQuery.mockReset();
  connectMock.mockClear();
  clientLog.sql = [];
  clientLog.released = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("readQueueState — one statement", () => {
  it("N ids → exactly 1 query, ids as a text[] and the device id as $2", async () => {
    answer();
    const ids = ["101", "102", "103", "104", "105"];
    const snap = await readQueueState(ids, DEVICE, createDeadline(60_000));
    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toBe(QUEUE_STATE_SQL);
    expect(params).toEqual([ids, DEVICE, null]);
    expect(Array.isArray(params[0])).toBe(true);
    expect([...snap.rows.keys()]).toEqual(ids);
    expect(snap.serverNow).toEqual(SERVER_NOW);
    expect(poolQuery).not.toHaveBeenCalled();
  });

  it("runs in a read-only transaction bounded on the server by what is left of the 5 s", async () => {
    // 8.23 — `runCross` subtracts the elapsed real ms from the bound; a frozen clock keeps it exact.
    vi.useFakeTimers({ toFake: ["Date"] });
    answer();
    await readQueueState(["1"], DEVICE, fixedDeadline(60_000));
    expect(clientLog.sql).toEqual([
      `BEGIN READ ONLY; SET LOCAL statement_timeout = ${QUEUE_STATE_TIMEOUT_MS}`,
      QUEUE_STATE_SQL.split("\n")[0],
      "COMMIT",
    ]);
    expect(clientLog.released).toEqual([undefined]);
    queryMock.mockClear();
    clientLog.sql = [];
    await readQueueState(["1"], DEVICE, fixedDeadline(1_200));
    expect(clientLog.sql[0]).toBe("BEGIN READ ONLY; SET LOCAL statement_timeout = 1200");
  });

  it("the SQL binds the ids as text[] and judges time with Postgres' now(), not the lambda's", () => {
    expect(QUEUE_STATE_SQL).toContain("unnest($1::text[])");
    expect(QUEUE_STATE_SQL).toContain("l.editing_until > now()");
    expect(QUEUE_STATE_SQL).toContain("now() AS server_now");
    // The holder's id is compared in SQL and never selected.
    expect(QUEUE_STATE_SQL).not.toMatch(/SELECT[^]*\bl\.editing_by\s*,/);
    expect(QUEUE_STATE_SQL).toContain("COALESCE(l.editing_by = $2, false) AS mine");
    // Read-only: a poll never writes.
    expect(QUEUE_STATE_SQL).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });

  it("repeated ids are queried once and answered once", async () => {
    answer();
    const snap = await readQueueState(["7", "8", "7"], null, createDeadline(60_000));
    expect(queryMock.mock.calls[0][1]).toEqual([["7", "8"], null, null]);
    expect(snap.rows.size).toBe(2);
  });

  it("no ids → no DB, `serverNow` null", async () => {
    const snap = await readQueueState([], DEVICE, createDeadline(60_000));
    expect(queryMock).not.toHaveBeenCalled();
    expect(snap).toEqual({ serverNow: null, rows: new Map(), billingStartAt: null });
  });

  it("without X-Device-Id, $2 is NULL (the SQL makes `mine` false, never NULL)", async () => {
    answer();
    await readQueueState(["1"], null, createDeadline(60_000));
    expect(queryMock.mock.calls[0][1][1]).toBeNull();
  });

  it("a malformed device id or id is a caller bug: RangeError, no DB", async () => {
    await expect(readQueueState(["1"], "ABC", createDeadline(60_000))).rejects.toBeInstanceOf(RangeError);
    await expect(readQueueState(["1"], DEVICE.toUpperCase(), createDeadline(60_000))).rejects.toBeInstanceOf(RangeError);
    await expect(readQueueState([""], DEVICE, createDeadline(60_000))).rejects.toBeInstanceOf(RangeError);
    await expect(readQueueState([7 as unknown as string], DEVICE, createDeadline(60_000))).rejects.toBeInstanceOf(RangeError);
    expect(queryMock).not.toHaveBeenCalled();
    expect(connectMock).not.toHaveBeenCalled();
  });
});

describe("readQueueState — time bound", () => {
  it("a statement slower than 5 s → QueueStateReadError('timeout'), late answer dropped", async () => {
    vi.useFakeTimers();
    let resolveLate: (v: unknown) => void = () => undefined;
    queryMock.mockReturnValue(new Promise((r) => (resolveLate = r)));
    const pending = readQueueState(["1"], DEVICE, fixedDeadline(60_000));
    const assertion = expect(pending).rejects.toMatchObject({ name: "QueueStateReadError", code: "timeout" });
    await vi.advanceTimersByTimeAsync(QUEUE_STATE_TIMEOUT_MS);
    await assertion;
    resolveLate({ rows: [raw("1")] }); // must not throw or resurrect anything
    await vi.advanceTimersByTimeAsync(0);
    expect(clientLog.sql.at(-1)).toBe("COMMIT");
    expect(clientLog.released).toEqual([undefined]);
  });

  it("a pool connection that arrives after the bound goes back unused (no statement sent)", async () => {
    vi.useFakeTimers();
    let handOver: () => void = () => undefined;
    const client = await connectMock();
    connectMock.mockClear();
    connectMock.mockImplementationOnce(() => new Promise((r) => (handOver = () => r(client))));
    const pending = readQueueState(["1"], DEVICE, fixedDeadline(60_000));
    const assertion = expect(pending).rejects.toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(QUEUE_STATE_TIMEOUT_MS);
    await assertion;
    handOver();
    await vi.advanceTimersByTimeAsync(0);
    expect(clientLog.sql).toEqual([]);
    expect(queryMock).not.toHaveBeenCalled();
    expect(clientLog.released).toEqual([undefined]);
  });

  it("Postgres cancelling the statement (57014) → 'timeout'; rolled back, connection kept", async () => {
    queryMock.mockRejectedValue(Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }));
    await expect(readQueueState(["1"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({ code: "timeout" });
    expect(clientLog.sql.at(-1)).toBe("ROLLBACK");
    expect(clientLog.released).toEqual([undefined]);
  });

  it("the bound is min(5 s, what is left of the request deadline)", async () => {
    vi.useFakeTimers();
    queryMock.mockReturnValue(new Promise(() => undefined));
    const pending = readQueueState(["1"], DEVICE, fixedDeadline(1_200));
    let settled = false;
    pending.catch(() => (settled = true));
    await vi.advanceTimersByTimeAsync(1_199);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).rejects.toMatchObject({ code: "timeout" });
  });

  it("an exhausted deadline never reaches the DB", async () => {
    await expect(readQueueState(["1"], DEVICE, fixedDeadline(0))).rejects.toMatchObject({
      name: "QueueStateReadError",
      code: "budget_exhausted",
    });
    expect(connectMock).not.toHaveBeenCalled();
  });

  it("a DB error → QueueStateReadError('query_failed') with the cause kept", async () => {
    const boom = new Error("relation \"consultation_edit_locks\" does not exist");
    queryMock.mockRejectedValue(boom);
    const err = await readQueueState(["1"], DEVICE, createDeadline(60_000)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QueueStateReadError);
    expect((err as QueueStateReadError).code).toBe("query_failed");
    expect((err as QueueStateReadError).cause).toBe(boom);
    expect(clientLog.sql.at(-1)).toBe("ROLLBACK");
  });

  it("no pool connection at all → 'query_failed'", async () => {
    connectMock.mockRejectedValueOnce(new Error("timeout exceeded when trying to connect"));
    await expect(readQueueState(["1"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({ code: "query_failed" });
  });
});

describe("readQueueState — raw rows into 5.3's inputs", () => {
  const STARTED = new Date("2026-10-05T14:58:00.000Z");

  it("claim columns pass through untouched (unknown status stays text for row 14)", async () => {
    answer({
      "1": { has_claim: true, status: "emitted", invoice_id: "INV-1", attempt_started_at: STARTED, has_rows: true, claim_row_status: "Accepted" },
      "2": { has_claim: true, status: "whatever", attempt_started_at: STARTED.toISOString(), last_error: "x" },
    });
    const { rows } = await readQueueState(["1", "2"], DEVICE, createDeadline(60_000));
    expect(rows.get("1")).toEqual({
      claim: { status: "emitted", invoiceId: "INV-1", lastError: null, attemptStartedAt: STARTED, attemptName: null, attemptSameUser: false },
      history: { hasRows: true, claimRowStatus: "Accepted", claimRowStampRequested: null },
      lock: null,
    });
    // A string timestamp (pg type parser off) is still a Date.
    expect(rows.get("2")?.claim).toEqual({ status: "whatever", invoiceId: null, lastError: "x", attemptStartedAt: STARTED, attemptName: null, attemptSameUser: false });
  });

  it("M.6a — `attempt_name`: a string passes, anything else is null; the SQL joins it from `attempt_by`", async () => {
    answer({
      "1": { has_claim: true, status: "pending", attempt_started_at: STARTED, attempt_name: "Andrea" },
      "2": { has_claim: true, status: "pending", attempt_started_at: STARTED, attempt_name: null },
      "3": { has_claim: true, status: "pending", attempt_started_at: STARTED, attempt_name: 7 as unknown as string },
    });
    const { rows } = await readQueueState(["1", "2", "3"], DEVICE, createDeadline(60_000));
    expect(["1", "2", "3"].map((id) => rows.get(id)?.claim?.attemptName)).toEqual(["Andrea", null, null]);
    expect(QUEUE_STATE_SQL).toContain("a.display_name AS attempt_name");
    expect(QUEUE_STATE_SQL).toContain("LEFT JOIN staff_users a ON a.id = c.attempt_by");
  });

  it("11.13 — `stamp_requested` of the claim's row: only a literal true/false passes, anything else is unknown", async () => {
    answer({
      "1": { has_claim: true, status: "emitted", invoice_id: "INV-1", attempt_started_at: STARTED, has_rows: true, claim_row_status: "Draft", claim_row_stamp_requested: true },
      "2": { has_claim: true, status: "emitted", invoice_id: "INV-2", attempt_started_at: STARTED, has_rows: true, claim_row_status: "Draft", claim_row_stamp_requested: false },
      "3": { has_claim: true, status: "emitted", invoice_id: "INV-3", attempt_started_at: STARTED, has_rows: true, claim_row_status: "Draft", claim_row_stamp_requested: null },
    });
    const snap = await readQueueState(["1", "2", "3"], DEVICE, createDeadline(60_000));
    expect(snap.rows.get("1")?.history.claimRowStampRequested).toBe(true);
    expect(snap.rows.get("2")?.history.claimRowStampRequested).toBe(false);
    expect(snap.rows.get("3")?.history.claimRowStampRequested).toBeNull();
    const reason = (id: string) => queueRowState({ ...snap.rows.get(id)!, now: snap.serverNow!, minAgeMinutes: 15 }).reason;
    expect([reason("1"), reason("2"), reason("3")]).toEqual(["dian_pending", null, null]);
  });

  it("11.13 — the flag is read from the claim's own row, in the same SELECT", () => {
    expect(QUEUE_STATE_SQL).toContain("bool_and(i.stamp_requested) FILTER (WHERE i.invoice_id = c.invoice_id) AS claim_row_stamp_requested");
  });

  it("B9 — history without a claim: claim null, hasRows true → FACTURADO in 5.3", async () => {
    answer({ "38": { has_rows: true } });
    const snap = await readQueueState(["38"], DEVICE, createDeadline(60_000));
    const row = snap.rows.get("38")!;
    expect(row.claim).toBeNull();
    expect(row.history).toEqual({ hasRows: true, claimRowStatus: null, claimRowStampRequested: null });
    expect(queueRowState({ ...row, now: snap.serverNow!, minAgeMinutes: 15 }).state).toBe("FACTURADO");
  });

  it("lock: own and foreign map `mine`, role and both instants; holder id never exposed", async () => {
    const since = new Date("2026-10-05T14:59:00.000Z");
    const until = new Date("2026-10-05T15:00:30.000Z");
    answer({
      own: { editing_role: "employee", editing_since: since, editing_until: until, mine: true },
      other: { editing_role: "admin", editing_since: since, editing_until: until, mine: false, editing_by: "f".repeat(32) },
    });
    const snap = await readQueueState(["own", "other"], DEVICE, createDeadline(60_000));
    expect(snap.rows.get("own")!.lock).toEqual({ role: "employee", since, until, mine: true, name: null, sameUser: false });
    expect(snap.rows.get("other")!.lock).toEqual({ role: "admin", since, until, mine: false, name: null, sameUser: false });
    expect(JSON.stringify([...snap.rows.values()])).not.toContain("f".repeat(32));
    const state = (id: string) => queueRowState({ ...snap.rows.get(id)!, now: snap.serverNow!, minAgeMinutes: 15 }).state;
    expect(state("own")).toBe("PENDIENTE");
    expect(state("other")).toBe("EN_EDICION");
  });

  it("T8: the other workstation's display_name reaches the lock; the SQL hides our own", async () => {
    const since = new Date("2026-10-05T14:59:00.000Z");
    const until = new Date("2026-10-05T15:00:30.000Z");
    answer({ other: { editing_role: "admin", editing_since: since, editing_until: until, mine: false, editing_name: "Ana Pérez" } });
    const snap = await readQueueState(["other"], DEVICE, createDeadline(60_000));
    expect(snap.rows.get("other")!.lock).toMatchObject({ mine: false, name: "Ana Pérez" });
    expect(QUEUE_STATE_SQL).toContain("LEFT JOIN staff_users u ON u.id = l.editing_user_id");
    expect(QUEUE_STATE_SQL).toMatch(/CASE WHEN COALESCE\(l\.editing_by = \$2, false\) THEN NULL ELSE u\.display_name END AS editing_name/);
    // PC6: the id is only ever COMPARED in the select list (`lock_same_user`), never returned.
    const selectList = QUEUE_STATE_SQL.split("FROM unnest")[0].replace(/COALESCE\((l\.editing_user_id|c\.attempt_by) = \$3::uuid, false\)/g, "");
    expect(selectList).not.toMatch(/editing_user_id|attempt_by/);
  });

  it("a NULL `mine` (no device id) reads as false", async () => {
    answer({ "1": { editing_role: "employee", editing_since: SERVER_NOW, editing_until: new Date(SERVER_NOW.getTime() + 60_000), mine: null } });
    const { rows } = await readQueueState(["1"], null, createDeadline(60_000));
    expect(rows.get("1")!.lock!.mine).toBe(false);
  });

  it.each([
    ["claim without status", { has_claim: true, status: null, attempt_started_at: STARTED }],
    ["claim with NULL attempt_started_at", { has_claim: true, status: "pending", attempt_started_at: null }],
    ["unparsable timestamp", { has_claim: true, status: "pending", attempt_started_at: "nope" }],
    ["lock role outside the CHECK", { editing_role: "root", editing_since: STARTED, editing_until: SERVER_NOW }],
    ["lock without since", { editing_role: "admin", editing_since: null, editing_until: SERVER_NOW }],
  ])("%s → QueueStateReadError('invalid_row')", async (_name, extra) => {
    answer({ "1": extra });
    await expect(readQueueState(["1"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({
      name: "QueueStateReadError",
      code: "invalid_row",
    });
  });

  it("a missing or duplicated id (joins no longer 1:1) → invalid_row, never a silent PENDIENTE", async () => {
    queryMock.mockResolvedValueOnce({ rows: [raw("1")] });
    await expect(readQueueState(["1", "2"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({ code: "invalid_row" });
    queryMock.mockResolvedValueOnce({ rows: [raw("1"), raw("1", { has_claim: true, status: "emitted", attempt_started_at: STARTED })] });
    await expect(readQueueState(["1"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({ code: "invalid_row" });
  });
});

describe("readQueueState — the billing cutoff in the same statement (F.2b)", () => {
  it("reads app_settings id = 1 in the cross itself: one statement, one snapshot, the same server bound", () => {
    expect(QUEUE_STATE_SQL).toContain("FROM app_settings WHERE id = 1");
    expect(QUEUE_STATE_SQL).toContain("COALESCE(s.has_settings, false) AS has_settings, s.billing_start_at");
  });

  it("no cutoff saved ⇒ billingStartAt null", async () => {
    answer();
    const snap = await readQueueState(["1", "2"], DEVICE, createDeadline(60_000));
    expect(snap.billingStartAt).toBeNull();
    expect(queryMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a Date", new Date("2026-10-20T13:00:00.000Z")],
    ["an ISO string", "2026-10-20T13:00:00.000Z"],
  ])("a saved cutoff as %s ⇒ that instant", async (_label, value) => {
    answer({ "1": { billing_start_at: value }, "2": { billing_start_at: value } });
    const snap = await readQueueState(["1", "2"], DEVICE, createDeadline(60_000));
    expect(snap.billingStartAt?.toISOString()).toBe("2026-10-20T13:00:00.000Z");
  });

  it("no app_settings row ⇒ settings_missing, never «no cutoff»", async () => {
    answer({ "1": { has_settings: false } });
    await expect(readQueueState(["1"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({
      name: "QueueStateReadError",
      code: "settings_missing",
    });
  });

  it("an unreadable cutoff ⇒ invalid_row", async () => {
    answer({ "1": { billing_start_at: "nope" } });
    await expect(readQueueState(["1"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({ code: "invalid_row" });
  });

  it("no ids ⇒ no query and nothing to classify", async () => {
    const snap = await readQueueState([], DEVICE, createDeadline(60_000));
    expect(snap.billingStartAt).toBeNull();
    expect(connectMock).not.toHaveBeenCalled();
  });
});

describe("PC6 — sameUser (the person, compared in SQL; an id never leaves)", () => {
  const USER = "00000000-0000-4000-8000-00000000000a";
  const LIVE = { editing_role: "employee", editing_since: SERVER_NOW, editing_until: new Date(SERVER_NOW.getTime() + 60_000) };

  it("the session's person is $3, a text-cast uuid compared with editing_user_id and attempt_by", async () => {
    answer();
    await readQueueState(["1"], DEVICE, createDeadline(60_000), USER);
    expect(queryMock.mock.calls[0][1]).toEqual([["1"], DEVICE, USER]);
    expect(QUEUE_STATE_SQL).toMatch(/COALESCE\(l\.editing_user_id = \$3::uuid, false\) AS lock_same_user/);
    expect(QUEUE_STATE_SQL).toMatch(/COALESCE\(c\.attempt_by = \$3::uuid, false\) AS attempt_same_user/);
  });

  it.each([[null], [undefined], ["not-a-uuid"], [""]])("no usable person (%j) ⇒ $3 is NULL, never a cast error", async (userId) => {
    answer();
    await readQueueState(["1"], DEVICE, createDeadline(60_000), userId as string | null | undefined);
    expect(queryMock.mock.calls[0][1][2]).toBeNull();
  });

  it("maps lock_same_user and attempt_same_user; only a literal true counts", async () => {
    answer({
      "1": { ...LIVE, lock_same_user: true },
      "2": { ...LIVE, lock_same_user: false },
      "3": { ...LIVE, lock_same_user: null },
      "4": { has_claim: true, status: "pending", attempt_started_at: SERVER_NOW, attempt_same_user: true },
      "5": { has_claim: true, status: "pending", attempt_started_at: SERVER_NOW, attempt_same_user: "t" },
    });
    const snap = await readQueueState(["1", "2", "3", "4", "5"], DEVICE, createDeadline(60_000), USER);
    expect(snap.rows.get("1")?.lock?.sameUser).toBe(true);
    expect(snap.rows.get("2")?.lock?.sameUser).toBe(false);
    expect(snap.rows.get("3")?.lock?.sameUser).toBe(false);
    expect(snap.rows.get("4")?.claim?.attemptSameUser).toBe(true);
    expect(snap.rows.get("5")?.claim?.attemptSameUser).toBe(false);
  });
});

describe("readQueueState — Plan V · V3.2: the active dismissal, in the same SELECT", () => {
  const AT = new Date("2026-11-20T15:30:00.000Z");

  it("joins queue_dismissals ONLY while not restored, and the dismisser's name from staff_users", () => {
    expect(QUEUE_STATE_SQL).toContain("LEFT JOIN queue_dismissals d ON d.document_key = q.id AND d.restored_at IS NULL");
    expect(QUEUE_STATE_SQL).toContain("LEFT JOIN staff_users dn ON dn.id = d.dismissed_by");
    expect(QUEUE_STATE_SQL).toContain("d.dismissed_at, dn.display_name AS dismissed_name");
    // The dismisser's id never leaves the server, as with the lock holder's.
    expect(QUEUE_STATE_SQL.split("FROM unnest")[0]).not.toMatch(/d\.dismissed_by/);
    expect(QUEUE_STATE_SQL).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });

  it("maps dismissed_at + name; no dismissal ⇒ no field; a non-string name is null", async () => {
    answer({
      "11260000001": { dismissed_at: AT, dismissed_name: "Andrea" },
      "11260000002": { dismissed_at: AT.toISOString(), dismissed_name: 7 },
      "11260000003": {},
    });
    const { rows } = await readQueueState(["11260000001", "11260000002", "11260000003"], DEVICE, createDeadline(60_000));
    expect(rows.get("11260000001")?.dismissal).toEqual({ at: AT, name: "Andrea" });
    expect(rows.get("11260000002")?.dismissal).toEqual({ at: AT, name: null });
    expect(rows.get("11260000003")).not.toHaveProperty("dismissal");
  });

  it("an unreadable dismissed_at is invalid_row, never «not dismissed»", async () => {
    answer({ "11260000001": { dismissed_at: "no-es-fecha", dismissed_name: "Andrea" } });
    await expect(readQueueState(["11260000001"], DEVICE, createDeadline(60_000))).rejects.toMatchObject({ code: "invalid_row" });
  });
});
