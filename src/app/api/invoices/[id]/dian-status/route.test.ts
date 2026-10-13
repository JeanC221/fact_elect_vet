import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/services/db", async () => {
  const { staffRowResult } = await import("@/test/staffSession");
  return { getPool: () => ({ query: async () => staffRowResult() }) };
});
vi.mock("@/services/dianManualCheck", () => ({ checkDianDocument: vi.fn() }));
vi.mock("@/services/siigoAuth", () => ({ getSiigoAccessToken: vi.fn(async () => ({ accessToken: "tok", partnerId: "P1" })) }));

import { POST } from "./route";
import { checkDianDocument } from "@/services/dianManualCheck";
import { getSiigoAccessToken } from "@/services/siigoAuth";
import { DIAN_CHECK_BUDGET_MS } from "@/services/httpTimeout";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { STAFF_ID, staffSessionToken } from "@/test/staffSession";
import { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

/** Task 11.12 — `POST /api/invoices/[id]/dian-status`: the HTTP side; the lease and the pass are `dianManualCheck`'s. */

let admin: string;
let employee: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  admin = await issueSessionCookie(ADMIN_SESSION);
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
});
beforeEach(() => {
  vi.mocked(checkDianDocument).mockReset();
  vi.mocked(getSiigoAccessToken).mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const url = (id: string) => `http://localhost/api/invoices/${encodeURIComponent(id)}/dian-status`;
const call = (id: string, cookie?: string) =>
  POST(cookie ? requestWithCookie(url(id), cookie, { method: "POST" }) : new NextRequest(url(id), { method: "POST" }), { params: Promise.resolve({ id }) });
const summary = (over: Record<string, unknown> = {}) => ({ checked: 1, accepted: 0, rejected: 0, unresolved: 1, siigoRequests: 1, stop: null, ...over });
const entry = { invoiceId: "A", status: "Accepted" };

describe("POST /api/invoices/[id]/dian-status — access and input", () => {
  it("no session → 401, nothing checked", async () => {
    expect((await call("A")).status).toBe(401);
    expect(checkDianDocument).not.toHaveBeenCalled();
  });

  it.each([["employee", () => employee], ["admin", () => admin]] as const)("%s session → checks as that role", async (role, cookie) => {
    vi.mocked(checkDianDocument).mockResolvedValue({ result: "checked", summary: summary(), entry: null });
    expect((await call("A", cookie())).status).toBe(200);
    expect(vi.mocked(checkDianDocument).mock.calls[0][0]).toEqual({ documentId: "A", actor: role, actorUserId: FIXTURE_STAFF_IDS[role] });
  });

  it("T8 (8.12): a person's session carries its staff id", async () => {
    vi.mocked(checkDianDocument).mockResolvedValue({ result: "checked", summary: summary(), entry: null });
    expect((await call("A", `${SESSION_COOKIE_NAME}=${await staffSessionToken()}`)).status).toBe(200);
    expect(vi.mocked(checkDianDocument).mock.calls[0][0]).toEqual({ documentId: "A", actor: "employee", actorUserId: STAFF_ID });
  });

  it.each(["a/b", "a b", "../x", "x".repeat(65)])("invalid id %j → 400 before the database or Siigo", async (id) => {
    const res = await call(id, employee);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_invoice_id");
    expect(checkDianDocument).not.toHaveBeenCalled();
  });

  it("the token is fetched under the request's deadline, only when the pass asks", async () => {
    vi.mocked(checkDianDocument).mockImplementation(async (_input, deps) => {
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      await deps.getSiigo();
      expect(deps.deadline.remainingMs()).toBeLessThanOrEqual(DIAN_CHECK_BUDGET_MS);
      return { result: "checked", summary: summary(), entry: null };
    });
    await call("A", employee);
    expect(getSiigoAccessToken).toHaveBeenCalledWith(undefined, expect.objectContaining({ remainingMs: expect.any(Function) }));
  });
});

describe("POST /api/invoices/[id]/dian-status — answers", () => {
  const answer = async (result: Awaited<ReturnType<typeof checkDianDocument>>) => {
    vi.mocked(checkDianDocument).mockResolvedValue(result);
    const res = await call("A", employee);
    return { status: res.status, body: await res.json() };
  };

  it("read and accepted → 200 checked/accepted with the row", async () => {
    await expect(answer({ result: "checked", summary: summary({ accepted: 1, unresolved: 0 }), entry: entry as never })).resolves.toEqual({
      status: 200, body: { result: "checked", outcome: "accepted", entry },
    });
  });

  it("read and rejected → outcome rejected; still Draft → unchanged", async () => {
    expect((await answer({ result: "checked", summary: summary({ rejected: 1, unresolved: 0 }), entry: null })).body.outcome).toBe("rejected");
    expect((await answer({ result: "checked", summary: summary(), entry: null })).body.outcome).toBe("unchanged");
  });

  it("throttled → 200 throttled with the row (no Siigo)", async () => {
    await expect(answer({ result: "throttled", entry: entry as never })).resolves.toEqual({ status: 200, body: { result: "throttled", entry } });
  });

  it("moved under the click → 409 busy", async () => {
    await expect(answer({ result: "busy" })).resolves.toMatchObject({ status: 409, body: { error: { code: "dian_check_busy" } } });
  });

  it("not in the history → 404", async () => {
    await expect(answer({ result: "not_found" })).resolves.toMatchObject({ status: 404, body: { error: { code: "invoice_not_found" } } });
  });

  it.each(["settled", "unknown_kind", "stamp_not_requested"] as const)("not applicable (%s) → 409 with its own message", async (reason) => {
    const { status, body } = await answer({ result: "not_applicable", reason });
    expect(status).toBe(409);
    expect(body.error.code).toBe("dian_check_not_applicable");
    expect(body.error.message.length).toBeGreaterThan(20);
  });

  it.each(["siigo_error", "siigo_auth", "deadline"])("Siigo never answered (%s) → 502, nothing changed", async (stop) => {
    await expect(answer({ result: "checked", summary: summary({ checked: 0, unresolved: 0, stop }), entry: null })).resolves.toMatchObject({
      status: 502, body: { error: { code: "siigo_unavailable" } },
    });
  });

  it("the write failed (database) → 503", async () => {
    await expect(answer({ result: "checked", summary: summary({ stop: "database_unavailable" }), entry: null })).resolves.toMatchObject({
      status: 503, body: { error: { code: "database_unavailable" } },
    });
  });

  it("a transition written, then /stamp/errors failed → still 200 rejected", async () => {
    const out = await answer({ result: "checked", summary: summary({ rejected: 1, unresolved: 0, stop: "siigo_error" }), entry: null });
    expect(out).toMatchObject({ status: 200, body: { outcome: "rejected" } });
  });

  it("the lease or classification cannot reach the database → 503", async () => {
    vi.mocked(checkDianDocument).mockRejectedValue(new Error("db down"));
    const res = await call("A", admin);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("database_unavailable");
  });
});
