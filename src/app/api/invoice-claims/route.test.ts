import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import type { NextRequest } from "next/server";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock }) }));

/**
 * Task 3.5 — the audit side of the route (same harness as `invoices/route.test.ts`).
 * `after()` is replaced by "start the task now and keep it"; the writer is a
 * fake whose failure mode each suite picks (`records`, `throws`, `hangs`).
 */
const audit = vi.hoisted(() => {
  const state = {
    mode: "records" as "records" | "throws" | "hangs",
    events: [] as Record<string, unknown>[],
    inflight: [] as Promise<unknown>[],
    hang: Promise.resolve(),
    release: () => {},
    reset() {
      state.mode = "records";
      state.events = [];
      state.hang = new Promise<void>((resolve) => { state.release = resolve; });
    },
  };
  return state;
});

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    audit.inflight.push(task());
  },
}));

vi.mock("@/services/auditLog", () => ({
  writeAuditEvent: vi.fn(async (event: Record<string, unknown>) => {
    audit.events.push(event);
    if (audit.mode === "throws") throw new Error("simulated audit failure");
    if (audit.mode === "hangs") await audit.hang;
  }),
}));

beforeEach(() => audit.reset());
afterEach(async () => {
  audit.release();
  await Promise.allSettled(audit.inflight.splice(0));
});

/** Wait for the scheduled audit task(s) of the request just made. */
async function auditedEvents() {
  await Promise.allSettled(audit.inflight.splice(0));
  return audit.events;
}

import { GET, DELETE } from "./route";

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  issueSessionCookie,
  requestWithCookie,
  EMPLOYEE_SESSION,
  FIXTURE_STAFF_IDS,
  sessionRequest,
  anonymousRequest,
} from "@/test/sessionRequest";

/**
 * D0 added a session guard to every route handler, so these tests now send a
 * genuinely signed cookie. An admin session is used because it satisfies both
 * `requireSession` and `requireAdmin`; the role boundary itself is covered by
 * `proxy.test.ts` and, for the emission-mode asymmetry, by the dedicated
 * employee cases in `src/app/api/emission-mode/route.test.ts`.
 */
let sessionCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
});

/** Authenticated request builder — same signature as the plain `new Request`. */
function authed(url: string, init: RequestInit = {}) {
  return requestWithCookie(url, sessionCookie, init);
}

const CONSULTATION_ID = "provet-consult-777";

function deleteRequest(query: string): NextRequest {
  return authed(`http://localhost/api/invoice-claims${query}`, { method: "DELETE" });
}

beforeEach(() => {
  queryMock.mockReset();
});

describe("GET /api/invoice-claims", () => {
  it("lists only claims an admin can act on (never cleanly emitted ones)", async () => {
    queryMock.mockResolvedValueOnce({
      rowCount: 2,
      rows: [
        { consultation_id: "c-1", status: "unknown", invoice_id: null, claimed_at: new Date("2026-09-01T10:00:00Z"), last_error: "Siigo no respondió en 120s." },
        { consultation_id: "c-2", status: "pending", invoice_id: null, claimed_at: new Date("2026-09-02T10:00:00Z"), last_error: null },
      ],
    });
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] }); // reconciliation state + heartbeat

    const res = await GET(authed("http://localhost/api/invoice-claims"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.count).toBe(2);
    expect(json.claims.map((c: { consultationId: string }) => c.consultationId)).toEqual(["c-1", "c-2"]);
    expect(queryMock.mock.calls[0][0]).toContain("status <> 'emitted'");
  });

  describe("Task 6.11 — reconciliation state", () => {
    const CLAIM_ROW = { consultation_id: "c-1", status: "unknown", invoice_id: null, claimed_at: new Date("2026-09-01T10:00:00Z"), last_error: null };

    /** Routes each query by its SQL: the claim list, the per-claim state, the cron heartbeat. */
    function mockDb(opts: { state?: unknown[] | Error; heartbeat?: unknown[] | Error } = {}) {
      queryMock.mockImplementation(async (sql: string) => {
        const pick = (v: unknown[] | Error | undefined) => {
          if (v instanceof Error) throw v;
          return { rowCount: (v ?? []).length, rows: v ?? [] };
        };
        if (sql.includes("FROM audit_events") && !sql.includes("invoice_claims")) return pick(opts.heartbeat);
        if (sql.includes("AS absent_proven")) return pick(opts.state);
        return { rowCount: 1, rows: [CLAIM_ROW] };
      });
    }

    it("merges each claim's state and returns the latest cron heartbeat", async () => {
      mockDb({
        state: [{
          consultation_id: "c-1", reconcile_checked_at: new Date("2026-10-05T11:00:00Z"), reconcile_absent_count: 2,
          reconcile_first_absent_at: new Date("2026-10-05T10:00:00Z"), absent_proven: true,
        }],
        heartbeat: [{ occurred_at: new Date("2026-10-05T11:23:00Z"), outcome: "ok", code: null }],
      });
      const json = await (await GET(authed("http://localhost/api/invoice-claims"))).json();
      expect(json.claims[0].reconcile).toEqual({
        checkedAt: "2026-10-05T11:00:00.000Z", absentCount: 2, firstAbsentAt: "2026-10-05T10:00:00.000Z", absentProven: true,
      });
      expect(json.heartbeat).toEqual({ status: "ok", lastRunAt: "2026-10-05T11:23:00.000Z", outcome: "ok", code: null });
    });

    it("the heartbeat only counts cron passes, not the queue's", async () => {
      mockDb();
      await GET(authed("http://localhost/api/invoice-claims"));
      const heartbeatSql = queryMock.mock.calls.map(([q]) => String(q)).find((q) => q.includes("ops.reconcile_run"))!;
      expect(heartbeatSql).toContain("detail->>'trigger' = 'cron'");
    });

    it("reports no heartbeat as 'none', not as healthy", async () => {
      mockDb();
      const json = await (await GET(authed("http://localhost/api/invoice-claims"))).json();
      expect(json.heartbeat).toEqual({ status: "none" });
    });

    it("an unreadable state or heartbeat never hides the claim list", async () => {
      mockDb({ state: new Error("boom"), heartbeat: new Error("boom") });
      const res = await GET(authed("http://localhost/api/invoice-claims"));
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json.count).toBe(1);
      expect(json.claims[0].reconcile).toBeNull();
      expect(json.heartbeat).toEqual({ status: "unreadable" });
    });

    it("«proven» requires the pass's own verdict, a reliable start and a standing streak (SQL)", async () => {
      mockDb();
      await GET(authed("http://localhost/api/invoice-claims"));
      const sql = queryMock.mock.calls.map(([q]) => String(q)).find((q) => q.includes("AS absent_proven"))!;
      expect(sql).toContain("e.code = 'absent_proven'");
      expect(sql).toContain("reconcile_absent_count >= 2");
      expect(sql).toContain("attempt_started_at >= c.claimed_at");
      expect(sql).toContain("e.occurred_at >= c.attempt_started_at");
      expect(sql).toContain("ORDER BY e.id DESC LIMIT 1"); // the LATEST verdict, not any
    });
  });

  it("returns 500 rather than an empty list when the database is unreachable — an empty list would read as 'nothing is blocked'", async () => {
    queryMock.mockRejectedValue(new Error("connection terminated"));
    const res = await GET(authed("http://localhost/api/invoice-claims"));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error.code).toBe("default");
    // F-02 — the raw database text stays in the server log.
    expect(json.error.message).not.toContain("connection terminated");
  });
});

/**
 * Task 3.5 (§7.2-A7) — the DELETE suite runs twice: with an audit writer that
 * THROWS and with one that never answers. Same assertions: the status, the
 * body and what was deleted cannot depend on the audit.
 */
describe.each(["throws", "hangs"] as const)("audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  describe("DELETE /api/invoice-claims", () => {
    it("releases a stuck claim so the consultation can be billed again", async () => {
      queryMock.mockResolvedValue({ rowCount: 1, rows: [{ status: "unknown", invoice_id: null }] });

      const res = await DELETE(deleteRequest(`?consultationId=${CONSULTATION_ID}`));
      const json = await res.json();

      expect(res.status).toBe(200);
      // Task 3.5: the existing body + the two fields of the deleted row.
      expect(json).toEqual({ released: true, consultationId: CONSULTATION_ID, previousStatus: "unknown", previousInvoiceId: null });
      expect(queryMock.mock.calls[0][0]).toContain("status <> 'emitted'");
    });

    it("REFUSES to release an already-emitted claim — that would allow a duplicate DIAN document", async () => {
      // The guarded DELETE matches nothing, then the follow-up read finds the row.
      queryMock
        .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // M.3 — the annulment-restore UPDATE misses too
        .mockResolvedValueOnce({
          rowCount: 1,
          rows: [{ consultation_id: CONSULTATION_ID, status: "emitted", invoice_id: "INV-1", claimed_at: new Date(), last_error: null }],
        });

      const res = await DELETE(deleteRequest(`?consultationId=${CONSULTATION_ID}`));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("claim_emitted");
      expect(json.error.message).toContain("nota crédito");
    });

    it("returns 404 when no claim exists for that consultation", async () => {
      queryMock
        .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // M.3 — the annulment-restore UPDATE misses too
        .mockResolvedValueOnce({ rowCount: 0, rows: [] });

      const res = await DELETE(deleteRequest(`?consultationId=${CONSULTATION_ID}`));

      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("claim_not_found");
    });

    it("returns 400 and touches the database when consultationId is missing", async () => {
      const res = await DELETE(deleteRequest(""));

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_consultation_id");
      expect(queryMock).not.toHaveBeenCalled();
    });

    it("returns 400 for a blank consultationId", async () => {
      const res = await DELETE(deleteRequest("?consultationId=%20%20"));

      expect(res.status).toBe(400);
      expect(queryMock).not.toHaveBeenCalled();
    });

    it("returns 400 for an absurdly long consultationId instead of passing it to the query", async () => {
      const res = await DELETE(deleteRequest(`?consultationId=${"a".repeat(300)}`));

      expect(res.status).toBe(400);
      expect(queryMock).not.toHaveBeenCalled();
    });

    it("returns 500 when the database fails, never a false 'released'", async () => {
      queryMock.mockRejectedValue(new Error("connection terminated"));

      const res = await DELETE(deleteRequest(`?consultationId=${CONSULTATION_ID}`));

      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error.code).toBe("default");
      expect(json.error.message).not.toContain("connection terminated");
    });
  });
});

describe("DELETE /api/invoice-claims — task 3.5: claim.admin_release after the response", () => {
  const url = `?consultationId=${CONSULTATION_ID}`;

  it("releasing an `unknown` claim records its prior state and invoice id", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [{ status: "unknown", invoice_id: "INV-3" }] });

    const res = await DELETE(deleteRequest(url));

    expect(await res.json()).toMatchObject({ previousStatus: "unknown", previousInvoiceId: "INV-3" });
    expect(await auditedEvents()).toEqual([{
      event: "claim.admin_release", outcome: "ok", http_status: 200, code: "released", consultation_id: CONSULTATION_ID,
      document_id: "INV-3", detail: { previousStatus: "unknown" }, actor_role: "admin", vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
  });

  it("an `emitted` claim still answers 409 without deleting anything, recorded as `blocked` / refused_emitted", async () => {
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // M.3 — the annulment-restore UPDATE misses too
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ consultation_id: CONSULTATION_ID, status: "emitted", invoice_id: "INV-1", claimed_at: new Date(), last_error: null }],
      });

    const res = await DELETE(deleteRequest(url));

    expect(res.status).toBe(409);
    expect(queryMock).toHaveBeenCalledTimes(3);
    expect(queryMock.mock.calls[0][0]).toMatch(/^DELETE[\s\S]*AND status <> 'emitted'/);
    expect(queryMock.mock.calls[1][0]).toMatch(/^UPDATE invoice_claims[\s\S]*SET status = 'emitted'/);
    expect(queryMock.mock.calls[2][0]).toMatch(/^SELECT/);
    const [event] = await auditedEvents();
    expect(event).toMatchObject({ outcome: "blocked", http_status: 409, code: "refused_emitted", consultation_id: CONSULTATION_ID });
    expect(event).not.toHaveProperty("document_id"); // the invoice id is not in the 409: not invented
  });

  it("M.3 — a pending attempt still in flight answers 409 claim_may_be_in_flight with its age, recorded as refused_in_flight", async () => {
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // M.3 — the annulment-restore UPDATE misses too
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ consultation_id: CONSULTATION_ID, status: "pending", last_error: null, minutes_since_start: "2", in_flight: true }],
      });
    const res = await DELETE(deleteRequest(url));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.code).toBe("claim_may_be_in_flight");
    expect(json.error.message).toContain("hace 2 minutos");
    expect(json.error.message).toContain("6 minutos");
    // The guards are in the DELETE itself (one statement, database clock), not decided by the follow-up read.
    expect(queryMock.mock.calls[0][0]).toContain("attempt_started_at <= now() - $2::int * interval '1 minute'");
    expect(queryMock.mock.calls[0][1]).toEqual([CONSULTATION_ID, 6]);
    const [event] = await auditedEvents();
    expect(event).toMatchObject({ outcome: "blocked", http_status: 409, code: "refused_in_flight", consultation_id: CONSULTATION_ID });
  });

  it("M.3 / Q1 — an unknown the reconciler has not proven absent answers 409 claim_not_proven_absent, recorded as refused_unproven", async () => {
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // M.3 — the annulment-restore UPDATE misses too
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{ consultation_id: CONSULTATION_ID, status: "unknown", last_error: "timeout", minutes_since_start: "90", in_flight: false }],
      });
    const res = await DELETE(deleteRequest(url));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.code).toBe("claim_not_proven_absent");
    expect(queryMock.mock.calls[0][0]).toContain("'absent_proven'");
    expect(queryMock.mock.calls[0][0]).toContain("facturas con la (misma )?marca");
    const [event] = await auditedEvents();
    expect(event).toMatchObject({ outcome: "blocked", http_status: 409, code: "refused_unproven" });
  });

  it("task 11.9b — an `annulling` with a reason answers 409 claim_annulment_unconfirmed without deleting, recorded as refused_unconfirmed", async () => {
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // M.3 — the annulment-restore UPDATE misses too
      .mockResolvedValueOnce({
        rowCount: 1,
        rows: [{
          consultation_id: CONSULTATION_ID, status: "annulling", invoice_id: "INV-1", claimed_at: new Date(),
          last_error: "La DIAN rechazó la nota crédito NC-1: la factura INV-1 sigue vigente.",
        }],
      });

    const res = await DELETE(deleteRequest(url));

    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error.code).toBe("claim_annulment_unconfirmed");
    expect(json.error.message).toMatch(/se cierra solo cuando la DIAN la acepte/);
    expect(queryMock).toHaveBeenCalledTimes(3);
    expect(queryMock.mock.calls[0][0]).toContain("AND NOT (status = 'annulling' AND last_error IS NOT NULL)");
    const [event] = await auditedEvents();
    expect(event).toMatchObject({ outcome: "blocked", http_status: 409, code: "refused_unconfirmed", consultation_id: CONSULTATION_ID });
  });

  it("404 → `blocked` / not_found", async () => {
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] }); // DELETE, restore UPDATE and the read all find nothing
    await DELETE(deleteRequest(url));
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 404, code: "not_found" })]);
  });

  it("an invalid consultationId is `blocked` and not recorded as a consultation", async () => {
    await DELETE(deleteRequest(`?consultationId=${"a".repeat(300)}`));
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 400, code: "invalid_consultation_id", consultation_id: null }),
    ]);
  });

  it("a database failure is `uncertain`: the DELETE may have committed", async () => {
    queryMock.mockRejectedValue(new Error("connection terminated"));
    await DELETE(deleteRequest(url));
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "uncertain", http_status: 500, code: "default" })]);
  });

  it("an employee refused by the guard is recorded as `blocked` / forbidden with their role", async () => {
    await DELETE(await sessionRequest(`/api/invoice-claims${url}`, EMPLOYEE_SESSION, { method: "DELETE" }));
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 403, code: "forbidden", actor_role: "employee" }),
    ]);
  });

  it("nothing of the server's message reaches the event; GET records nothing", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 0, rows: [] }).mockResolvedValueOnce({
      rowCount: 1,
      rows: [{ consultation_id: CONSULTATION_ID, status: "emitted", invoice_id: "INV-1", claimed_at: new Date(), last_error: null }],
    });
    await DELETE(deleteRequest(url));
    expect(JSON.stringify(await auditedEvents())).not.toMatch(/DIAN|nota|message/);

    audit.events = [];
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
    await GET(authed("http://localhost/api/invoice-claims"));
    expect(await auditedEvents()).toEqual([]);
  });
});

/**
 * Admin-only on EVERY method, asserted from the handler. Releasing a claim
 * removes the only server-side guard against stamping a second DIAN document
 * for the same consultation, so the method exception granted to
 * `GET /api/emission-mode` must never leak here.
 */
describe("/api/invoice-claims — admin-only on both methods, enforced by the handler", () => {
  it("refuses an employee GET with 403", async () => {
    const res = await GET(await sessionRequest("/api/invoice-claims", EMPLOYEE_SESSION));
    expect(res.status).toBe(403);
  });

  it("refuses an employee DELETE with 403 and never reaches the claim service", async () => {
    queryMock.mockReset();
    const res = await DELETE(
      await sessionRequest("/api/invoice-claims?consultationId=c-1", EMPLOYEE_SESSION, { method: "DELETE" }),
    );
    expect(res.status).toBe(403);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("refuses an anonymous DELETE with 401", async () => {
    const res = await DELETE(anonymousRequest("/api/invoice-claims?consultationId=c-1", { method: "DELETE" }));
    expect(res.status).toBe(401);
  });
});
