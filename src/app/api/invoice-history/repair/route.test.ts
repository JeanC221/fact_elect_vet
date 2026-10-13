import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

/**
 * Task 4.7 — HTTP contract of `/api/invoice-history/repair`. The repair logic
 * (claims, Siigo read, transaction) is covered by `invoiceHistoryRepair.test.ts`;
 * here the service is mocked to pin the role guard, the body validation, the
 * outcome → status mapping and the lazy Siigo token.
 */

const { svc, auth } = vi.hoisted(() => ({
  svc: { listHistoryOrphans: vi.fn(), repairHistoryOrphan: vi.fn() },
  auth: { getSiigoAccessToken: vi.fn() },
}));
vi.mock("@/services/db", () => ({ getPool: vi.fn() }));

/**
 * Task 3.8 — the audit side (same harness as the config routes): `after()` runs
 * the task now and keeps it; the writer is a fake that records, throws or hangs.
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
async function auditedEvents() {
  await Promise.allSettled(audit.inflight.splice(0));
  return audit.events;
}
vi.mock("@/services/invoiceHistoryRepair", () => svc);
vi.mock("@/services/siigoAuth", async (orig) => ({
  ...(await orig<typeof import("@/services/siigoAuth")>()),
  getSiigoAccessToken: auth.getSiigoAccessToken,
}));

import { GET, POST, maxDuration } from "./route";
import { SiigoApiError } from "@/services/siigoApi";
import { SiigoAuthError } from "@/services/siigoAuth";
import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  FIXTURE_STAFF_IDS,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const URL_ = "http://localhost/api/invoice-history/repair";
const post = (body: unknown, cookie = adminCookie) =>
  POST(requestWithCookie(URL_, cookie, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

const ENTRY = {
  invoiceId: "INV-1",
  cufe: "CUFE-1",
  status: "Accepted",
  consultationId: "c-1",
  paymentMethod: "Efectivo",
  emittedAt: new Date("2026-10-02T14:00:00.000Z"),
};

beforeEach(() => {
  svc.listHistoryOrphans.mockReset();
  svc.repairHistoryOrphan.mockReset();
  auth.getSiigoAccessToken.mockReset();
  auth.getSiigoAccessToken.mockResolvedValue({ accessToken: "tok", partnerId: "p" });
});

describe("role guard (requireAdmin, behind proxy.ts)", () => {
  it("employee → 403 on GET and POST, the service is never reached", async () => {
    expect((await GET(requestWithCookie(URL_, employeeCookie))).status).toBe(403);
    expect((await post({ documentId: "INV-1" }, employeeCookie)).status).toBe(403);
    expect(svc.listHistoryOrphans).not.toHaveBeenCalled();
    expect(svc.repairHistoryOrphan).not.toHaveBeenCalled();
  });
});

describe("GET /api/invoice-history/repair", () => {
  it("lists the orphans", async () => {
    svc.listHistoryOrphans.mockResolvedValue([{ kind: "invoice", documentId: "INV-1", consultationId: "c-1", resolvedAt: null }]);
    const res = await GET(requestWithCookie(URL_, adminCookie));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ orphans: [{ kind: "invoice", documentId: "INV-1", consultationId: "c-1", resolvedAt: null }], count: 1 });
  });

  it("database down → 503, never an empty list", async () => {
    svc.listHistoryOrphans.mockRejectedValue(new Error("ECONNREFUSED"));
    const res = await GET(requestWithCookie(URL_, adminCookie));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("database_unavailable");
    expect(json.orphans).toBeUndefined();
  });
});

describe("POST /api/invoice-history/repair", () => {
  it.each([[{}], [{ documentId: "" }], [{ documentId: "INV-1", kind: "invoice" }], ["no-json"]])("invalid body %j → 400, no repair", async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_payload");
    expect(svc.repairHistoryOrphan).not.toHaveBeenCalled();
  });

  it("repaired → 200 with the row; the token is fetched only through the lazy getter", async () => {
    svc.repairHistoryOrphan.mockImplementation(async (_id: string, deps: { getSiigo: () => Promise<unknown> }) => {
      await deps.getSiigo();
      return { outcome: "repaired", kind: "invoice", entry: ENTRY, annulledOriginal: null };
    });
    const res = await post({ documentId: " INV-1 " });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.outcome).toBe("repaired");
    expect(json.entry.invoiceId).toBe("INV-1");
    expect(svc.repairHistoryOrphan.mock.calls[0][0]).toBe("INV-1");
    expect(auth.getSiigoAccessToken).toHaveBeenCalledTimes(1);
    // The token request is bounded by the route's deadline.
    expect(auth.getSiigoAccessToken.mock.calls[0][1]).toMatchObject({ remainingMs: expect.any(Function) });
  });

  it("already_present → 200, no Siigo token", async () => {
    svc.repairHistoryOrphan.mockResolvedValue({ outcome: "already_present", entry: ENTRY });
    const res = await post({ documentId: "INV-1" });
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe("already_present");
    expect(auth.getSiigoAccessToken).not.toHaveBeenCalled();
  });

  it.each([
    [{ outcome: "not_found" }, 404, "history_repair_not_found"],
    [{ outcome: "not_repairable", status: "pending" }, 409, "history_repair_not_repairable"],
    [{ outcome: "not_repairable", status: "unknown" }, 409, "history_repair_not_repairable"],
    [{ outcome: "mismatch", detail: "La nota crédito NC-9 es sobre otra factura." }, 409, "history_repair_mismatch"],
    [{ outcome: "claim_changed" }, 409, "history_repair_claim_changed"],
  ])("%j → %i %s", async (outcome, status, code) => {
    svc.repairHistoryOrphan.mockResolvedValue(outcome);
    const res = await post({ documentId: "INV-1" });
    expect(res.status).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  });

  it("the not-repairable message names the state and points to T6", async () => {
    svc.repairHistoryOrphan.mockResolvedValue({ outcome: "not_repairable", status: "unknown" });
    const message = (await (await post({ documentId: "INV-1" })).json()).error.message as string;
    expect(message).toContain("unknown");
    expect(message).toContain("T6");
  });

  it.each([
    [new SiigoAuthError("invalid_credentials", "x"), 502, "invalid_credentials"],
    [new SiigoAuthError("request_budget_exhausted", "Sin tiempo para el token."), 504, "request_budget_exhausted"],
    [new SiigoApiError("request_timeout", "Siigo no respondió."), 504, "request_timeout"],
    [new SiigoApiError("default", "No se pudo leer la factura (HTTP 404).", 404), 502, "default"],
    [new SiigoApiError("invalid_payload", "La factura leída no tiene el formato esperado."), 502, "invalid_payload"],
    [new Error("ECONNREFUSED"), 500, "default"],
    [new SyntaxError("Unexpected token < in JSON"), 500, "default"],
  ])("%s → %i", async (err, status, code) => {
    svc.repairHistoryOrphan.mockRejectedValue(err);
    const res = await post({ documentId: "INV-1" });
    expect(res.status).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  });

  it("maxDuration leaves room over the 60 s repair budget", () => {
    expect(maxDuration).toBe(80);
  });
});

/** Task 3.8 (§7.2-A1) — the events `POST` writes after answering. */
describe("POST /api/invoice-history/repair — history.repair events", () => {
  it("repaired → ok / repaired with the deduced kind, document and consultation", async () => {
    svc.repairHistoryOrphan.mockResolvedValue({ outcome: "repaired", kind: "annulment", entry: ENTRY, annulledOriginal: null });
    expect((await post({ documentId: "INV-1" })).status).toBe(200);
    expect(await auditedEvents()).toEqual([{
      event: "history.repair", outcome: "ok", actor_role: "admin", http_status: 200, code: "repaired",
      document_id: "INV-1", consultation_id: "c-1", detail: { kind: "annulment" }, vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
  });

  it("already_present → ok / already_present, no kind", async () => {
    svc.repairHistoryOrphan.mockResolvedValue({ outcome: "already_present", entry: ENTRY });
    await post({ documentId: "INV-1" });
    const [event] = await auditedEvents();
    expect(event).toEqual(expect.objectContaining({ outcome: "ok", code: "already_present", document_id: "INV-1" }));
    expect(event).not.toHaveProperty("detail");
  });

  it.each([
    [{ outcome: "not_found" }, "history_repair_not_found"],
    [{ outcome: "not_repairable", status: "pending" }, "history_repair_not_repairable"],
    [{ outcome: "mismatch", detail: "x" }, "history_repair_mismatch"],
    [{ outcome: "claim_changed" }, "history_repair_claim_changed"],
  ])("%j → blocked / %s, the requested document kept", async (outcome, code) => {
    svc.repairHistoryOrphan.mockResolvedValue(outcome);
    await post({ documentId: " INV-1 " });
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", code, document_id: "INV-1" })]);
  });

  it("invalid body → blocked / invalid_payload, no document", async () => {
    await post({ documentId: "INV-1", kind: "invoice" });
    const [event] = await auditedEvents();
    expect(event).toEqual(expect.objectContaining({ outcome: "blocked", code: "invalid_payload", http_status: 400, document_id: null }));
  });

  it("Siigo failure (nothing written) → failed; 500 (may have committed) → uncertain", async () => {
    svc.repairHistoryOrphan.mockRejectedValueOnce(new SiigoApiError("request_timeout", "Siigo no respondió."));
    await post({ documentId: "INV-1" });
    svc.repairHistoryOrphan.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    await post({ documentId: "INV-1" });
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "failed", http_status: 504, code: "request_timeout" }),
      expect.objectContaining({ outcome: "uncertain", http_status: 500, code: "default" }),
    ]);
  });

  it("an employee's 403 → blocked / forbidden", async () => {
    await post({ documentId: "INV-1" }, employeeCookie);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ actor_role: "employee", outcome: "blocked", code: "forbidden" })]);
  });

  it("GET writes no event", async () => {
    svc.listHistoryOrphans.mockResolvedValue([]);
    await GET(requestWithCookie(URL_, adminCookie));
    expect(await auditedEvents()).toEqual([]);
  });
});

describe.each(["throws", "hangs"] as const)("POST /api/invoice-history/repair — audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  it("answers exactly as without the audit", async () => {
    svc.repairHistoryOrphan.mockResolvedValue({ outcome: "repaired", kind: "invoice", entry: ENTRY, annulledOriginal: null });
    const res = await post({ documentId: "INV-1" });
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe("repaired");
  });
});
