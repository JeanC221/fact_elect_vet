import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";
import type { AuditDescriber } from "@/mappers/auditEvent";

const hooks = vi.hoisted(() => ({ afterAvailable: false, tasks: [] as (() => Promise<unknown>)[] }));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: vi.fn((task: () => Promise<unknown>) => {
      if (!hooks.afterAvailable) return actual.after(task); // the real one: throws outside a request scope
      hooks.tasks.push(task);
    }),
  };
});

vi.mock("@/services/db", async () => {
  const { staffRowResult } = await import("@/test/staffSession");
  return { getPool: () => ({ query: async () => staffRowResult() }) };
});
vi.mock("@/services/auditLog", () => ({ writeAuditEvent: vi.fn(async () => undefined) }));

import { after } from "next/server";
import { writeAuditEvent } from "@/services/auditLog";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { STAFF_ID, staffSessionToken } from "@/test/staffSession";
import { withAudit } from "./withAudit";

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const body = { consultationId: "C-1", payload: { secret: "x" } };
function post(cookie: string | null, headers: Record<string, string> = {}): NextRequest {
  const init = { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) };
  return cookie ? requestWithCookie("http://localhost/api/x", cookie, init) : new NextRequest("http://localhost/api/x", init);
}

const describeEcho: AuditDescriber = ({ request, status, response }) => ({
  event: "invoice.emit",
  outcome: status === null ? "uncertain" : "ok",
  http_status: status,
  consultation_id: (request as { consultationId?: string } | undefined)?.consultationId ?? null,
  code: (response as { code?: string } | undefined)?.code ?? null,
});

/** Run the scheduled task(s) — whether they went through `after()` or the detached fallback. */
async function settle() {
  for (const task of hooks.tasks.splice(0)) await task();
  await vi.waitFor(() => expect(vi.mocked(writeAuditEvent).mock.calls.length + errors().length).toBeGreaterThan(0));
}
let errSpy: { mock: { calls: unknown[][] }; mockRestore: () => void };
const errors = () => errSpy.mock.calls.filter(([m]: unknown[]) => String(m).startsWith("[audit]"));

beforeEach(() => {
  vi.clearAllMocks();
  hooks.afterAvailable = false;
  hooks.tasks = [];
  errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => errSpy.mockRestore());

describe("withAudit", () => {
  it("returns the very same response object; the handler still reads the request body", async () => {
    const response = NextResponse.json({ code: "Accepted" }, { status: 200 });
    const handler = vi.fn(async (req: NextRequest) => {
      expect(await req.json()).toEqual(body);
      return response;
    });

    const res = await withAudit(describeEcho, handler)(post(adminCookie, { "x-vercel-id": "iad1::abc" }));
    await settle();

    expect(res).toBe(response);
    expect(writeAuditEvent).toHaveBeenCalledTimes(1);
    expect(writeAuditEvent).toHaveBeenCalledWith({
      event: "invoice.emit", outcome: "ok", http_status: 200, consultation_id: "C-1", code: "Accepted",
      actor_role: "admin", vercel_id: "iad1::abc", actor_user_id: FIXTURE_STAFF_IDS.admin,
    });
  });

  it("PC8: a valid X-Puesto lands in detail.puesto; a missing or invalid one leaves the event and the response untouched", async () => {
    const withDetail: AuditDescriber = (x) => ({ ...describeEcho(x)!, detail: { persisted: true } });
    const run = async (headers: Record<string, string>) => {
      const response = NextResponse.json({ code: "Accepted" });
      const res = await withAudit(withDetail, async () => response)(post(adminCookie, headers));
      await settle();
      expect(res).toBe(response);
    };
    await run({ "x-puesto": "0a1b2c3d" });
    expect(vi.mocked(writeAuditEvent).mock.calls[0][0].detail).toEqual({ persisted: true, puesto: "0a1b2c3d" });
    for (const bad of [{}, { "x-puesto": "10.0.0.1" }, { "x-puesto": "ZZZZZZZZ" }] as Record<string, string>[]) {
      vi.mocked(writeAuditEvent).mockClear();
      await run(bad);
      expect(writeAuditEvent).toHaveBeenCalledTimes(1);
      expect(vi.mocked(writeAuditEvent).mock.calls[0][0].detail).toEqual({ persisted: true });
    }
  });

  it("the role comes from the session cookie", async () => {
    await withAudit(describeEcho, async () => NextResponse.json({}))(post(employeeCookie));
    await settle();
    expect(writeAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ actor_role: "employee", vercel_id: null }));
  });

  it("T8 (8.12): a person's session writes their staff id", async () => {
    await withAudit(describeEcho, async () => NextResponse.json({}))(post(`${SESSION_COOKIE_NAME}=${await staffSessionToken()}`));
    await settle();
    expect(writeAuditEvent).toHaveBeenLastCalledWith(expect.objectContaining({ actor_role: "employee", actor_user_id: STAFF_ID }));
  });

  it("T8 (8.12): the actor is the session's, whatever the describer returns", async () => {
    const forged: AuditDescriber = () => ({ event: "invoice.emit", outcome: "ok", actor_role: "admin", actor_user_id: "11111111-1111-4111-8111-111111111111" } as never);
    await withAudit(forged, async () => NextResponse.json({}))(post(employeeCookie));
    await settle();
    expect(writeAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ actor_role: "employee", actor_user_id: FIXTURE_STAFF_IDS.employee }));
  });

  it("the role is the session's as the request began: one that expires mid-request still gets its event", async () => {
    const realNow = Date.now;
    const handler = async () => {
      await new Promise((r) => setTimeout(r, 20));
      vi.spyOn(Date, "now").mockReturnValue(realNow() + 9 * 3600 * 1000); // past the 8 h TTL
      return NextResponse.json({});
    };
    try {
      await withAudit(describeEcho, handler)(post(adminCookie));
      await settle();
    } finally {
      vi.mocked(Date.now).mockRestore();
    }
    expect(writeAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ actor_role: "admin" }));
  });

  it("uses after() when it is available: nothing is written until the response is out", async () => {
    hooks.afterAvailable = true;

    await withAudit(describeEcho, async () => NextResponse.json({}))(post(adminCookie));

    expect(after).toHaveBeenCalledTimes(1);
    expect(writeAuditEvent).not.toHaveBeenCalled();
    await settle();
    expect(writeAuditEvent).toHaveBeenCalledTimes(1);
  });

  it("a handler exception is rethrown as is and recorded as `uncertain` with no status", async () => {
    const boom = new Error("boom");

    await expect(withAudit(describeEcho, async () => { throw boom; })(post(adminCookie))).rejects.toBe(boom);
    await settle();

    expect(writeAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ outcome: "uncertain", http_status: null }));
  });

  it("a describer that throws changes nothing: same response, the failure is logged by event name only", async () => {
    const response = NextResponse.json({ ok: true });
    const res = await withAudit(() => { throw new Error("bad describer"); }, async () => response)(post(adminCookie));
    await settle();

    expect(res).toBe(response);
    expect(writeAuditEvent).not.toHaveBeenCalled();
    expect(errors()).toEqual([["[audit] no se pudo construir el evento", "desconocido"]]);
  });

  it("a writer that rejects changes nothing: same response, logged, no unhandled rejection", async () => {
    vi.mocked(writeAuditEvent).mockRejectedValueOnce(new Error("db down"));
    const response = NextResponse.json({ ok: true });

    const res = await withAudit(describeEcho, async () => response)(post(adminCookie));
    await settle();
    await vi.waitFor(() => expect(errors()).toHaveLength(1));

    expect(res).toBe(response);
    expect(errors()[0]).toEqual(["[audit] no se pudo construir el evento", "invoice.emit"]);
  });

  it("without a valid session nothing is described or written", async () => {
    const describer = vi.fn(describeEcho);

    await withAudit(describer, async () => NextResponse.json({}, { status: 401 }))(post(null));
    await new Promise((r) => setTimeout(r, 10));

    expect(describer).not.toHaveBeenCalled();
    expect(writeAuditEvent).not.toHaveBeenCalled();
    expect(errors()).toEqual([]);
  });

  it("hands the describer the URL query (task 3.5): first value per key, as `searchParams.get` reads it", async () => {
    const seen = vi.fn<AuditDescriber>(() => null);
    const req = requestWithCookie("http://localhost/api/x?consultationId=A&consultationId=B&__proto__=p&constructor=c", adminCookie, { method: "DELETE" });

    await withAudit(seen, async () => NextResponse.json({}))(req);
    await vi.waitFor(() => expect(seen).toHaveBeenCalledTimes(1));

    expect(Object.entries(seen.mock.calls[0][0].query ?? {})).toEqual([["consultationId", "A"], ["__proto__", "p"], ["constructor", "c"]]);
  });

  it("a describer returning null writes nothing", async () => {
    await withAudit(() => null, async () => NextResponse.json({}))(post(adminCookie));
    await new Promise((r) => setTimeout(r, 10));
    expect(writeAuditEvent).not.toHaveBeenCalled();
    expect(errors()).toEqual([]);
  });
});
