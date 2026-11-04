import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

vi.mock("@/services/creditNoteClaims", async () => {
  const actual = await vi.importActual<typeof import("@/services/creditNoteClaims")>("@/services/creditNoteClaims");
  return { ...actual, listOpenCreditNoteClaims: vi.fn(), releaseCreditNoteClaimAsAdmin: vi.fn() };
});

/**
 * Task 3.6 — the audit side of the route (same harness as `invoice-claims/route.test.ts`).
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
import { listOpenCreditNoteClaims, releaseCreditNoteClaimAsAdmin } from "@/services/creditNoteClaims";
import { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

let admin: string;
let employee: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  admin = await issueSessionCookie(ADMIN_SESSION);
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
});
beforeEach(() => vi.clearAllMocks());

const url = (q = "") => `http://localhost/api/credit-note-claims${q}`;
const released = (status: "pending" | "unknown" | "rejected", siigoCreditNoteId: string | null = null) => ({
  outcome: "released" as const,
  previous: { status, siigoCreditNoteId, originalConsultationId: "7" },
});

describe("GET /api/credit-note-claims", () => {
  it("lists open credit-note claims for an admin", async () => {
    vi.mocked(listOpenCreditNoteClaims).mockResolvedValue([
      { provetCreditNoteId: "60", originalConsultationId: "7", siigoInvoiceId: "GUID-50", status: "unknown", siigoCreditNoteId: null, dianReason: 1, amountCents: 10000, claimedAt: new Date("2026-09-22T10:00:00Z"), resolvedAt: null, lastError: "timeout" },
    ]);
    const res = await GET(requestWithCookie(url(), admin));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.count).toBe(1);
    expect(json.claims[0]).toMatchObject({ provetCreditNoteId: "60", status: "unknown", amountCents: 10000 });
  });

  it("refuses an employee at the handler too (defense in depth)", async () => {
    const res = await GET(requestWithCookie(url(), employee));
    expect(res.status).toBe(403);
    expect(listOpenCreditNoteClaims).not.toHaveBeenCalled();
  });

  it("storage failure → 500, never an empty list", async () => {
    vi.mocked(listOpenCreditNoteClaims).mockRejectedValue(new Error("down"));
    expect((await GET(requestWithCookie(url(), admin))).status).toBe(500);
  });

  it("task 3.6 — GET records nothing", async () => {
    vi.mocked(listOpenCreditNoteClaims).mockResolvedValue([]);
    await GET(requestWithCookie(url(), admin));
    expect(await auditedEvents()).toEqual([]);
  });
});

/**
 * Task 3.6 (§7.2-A7) — the DELETE suite runs twice: with an audit writer that
 * THROWS and with one that never answers. Same assertions: the status and the
 * body cannot depend on the audit.
 */
describe.each(["throws", "hangs"] as const)("audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  describe("DELETE /api/credit-note-claims", () => {
    it("releases a stuck claim", async () => {
      vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue(released("unknown"));
      const res = await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }));
      expect(res.status).toBe(200);
      // Task 3.6: the existing body + the three fields of the deleted row.
      expect(await res.json()).toEqual({
        released: true, provetCreditNoteId: "60", previousStatus: "unknown", previousSiigoCreditNoteId: null, originalConsultationId: "7",
      });
      expect(releaseCreditNoteClaimAsAdmin).toHaveBeenCalledWith("60");
    });

    it("refuses a RESOLVED claim with 409 — it is the only record the DIAN document exists", async () => {
      vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue({ outcome: "refused_resolved" });
      const res = await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("claim_resolved");
    });

    it("M.3 — refuses a pending attempt still in flight with 409 claim_may_be_in_flight and its age", async () => {
      vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue({ outcome: "refused_in_flight", minutesSinceStart: 0 });
      const res = await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }));
      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.error.code).toBe("claim_may_be_in_flight");
      expect(json.error.message).toContain("hace menos de un minuto");
    });

    it("404 when there is nothing to release; 400 without an id", async () => {
      vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue({ outcome: "not_found" });
      expect((await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }))).status).toBe(404);
      expect((await DELETE(requestWithCookie(url(), admin, { method: "DELETE" }))).status).toBe(400);
    });

    it("500 when the database fails, never a false 'released'", async () => {
      vi.mocked(releaseCreditNoteClaimAsAdmin).mockRejectedValue(new Error("connection terminated"));
      const res = await DELETE(requestWithCookie(url("?provetCreditNoteId=60"), admin, { method: "DELETE" }));
      expect(res.status).toBe(500);
      const json = await res.json();
      expect(json.error.code).toBe("default");
      // F-02 — the raw database text stays in the server log.
      expect(json.error.message).not.toContain("connection terminated");
    });
  });
});

describe("DELETE /api/credit-note-claims — task 3.6: credit_note_claim.admin_release after the response", () => {
  const del = (q = "?provetCreditNoteId=60", cookie = admin) => DELETE(requestWithCookie(url(q), cookie, { method: "DELETE" }));

  it("releasing a `rejected` claim records its prior state, its Siigo document and the original consultation", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue(released("rejected", "NC-S-2"));
    await del();
    expect(await auditedEvents()).toEqual([{
      event: "credit_note_claim.admin_release", outcome: "ok", http_status: 200, code: "released", related_id: "60",
      consultation_id: "7", document_id: "NC-S-2", detail: { previousStatus: "rejected" }, actor_role: "admin", vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
  });

  it("409 → `blocked` / refused_resolved, with no consultation or document invented", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue({ outcome: "refused_resolved" });
    const [event] = await del().then(auditedEvents);
    expect(event).toMatchObject({ outcome: "blocked", http_status: 409, code: "refused_resolved", related_id: "60" });
    expect(event).not.toHaveProperty("document_id");
    expect(event).not.toHaveProperty("consultation_id");
  });

  it("404 → `blocked` / not_found", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue({ outcome: "not_found" });
    await del();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 404, code: "not_found" })]);
  });

  it("an invalid id is `blocked` and never recorded as the credit note", async () => {
    await del(`?provetCreditNoteId=${"a".repeat(300)}`);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 400, code: "invalid_credit_note_id", related_id: null }),
    ]);
    expect(releaseCreditNoteClaimAsAdmin).not.toHaveBeenCalled();
  });

  it("a database failure is `uncertain`: the DELETE may have committed", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockRejectedValue(new Error("connection terminated"));
    await del();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "uncertain", http_status: 500, code: "default" })]);
  });

  it("an employee refused by the guard is recorded as `blocked` / forbidden with their role", async () => {
    await del("?provetCreditNoteId=60", employee);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 403, code: "forbidden", actor_role: "employee" }),
    ]);
    expect(releaseCreditNoteClaimAsAdmin).not.toHaveBeenCalled();
  });

  it("nothing of the server's message reaches the event", async () => {
    vi.mocked(releaseCreditNoteClaimAsAdmin).mockResolvedValue({ outcome: "refused_resolved" });
    await del();
    expect(JSON.stringify(await auditedEvents())).not.toMatch(/DIAN|Siigo|message/);
  });
});
