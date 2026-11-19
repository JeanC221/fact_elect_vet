import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Task 5.6 — the soft lock endpoint. The store is replaced by an in-memory
 * model of §9.2-E's statement (own/expired/takeover overwrite; release only the
 * own row) so the HTTP contract is exercised end to end: session, ids, the role
 * taken from the JWT, `sendBeacon`, and the takeover audit. The SQL itself runs
 * against a real Postgres in the store's record (§9.3, 5.6).
 */

const store = vi.hoisted(() => {
  type Row = { by: string; role: "admin" | "employee"; since: Date; until: Date };
  const state = {
    rows: new Map<string, Row>(),
    now: new Date("2026-10-06T15:00:00.000Z"),
    fail: null as Error | null,
    sameUser: false,
  };
  return state;
});

vi.mock("@/services/editLockStore", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/editLockStore")>();
  return {
    ...real,
    acquireEditLock: vi.fn(async (i: { consultationId: string; deviceId: string; role: "admin" | "employee"; takeover: boolean }) => {
      if (store.fail) throw store.fail;
      const now = store.now;
      const prev = store.rows.get(i.consultationId);
      const live = prev && prev.until > now ? prev : undefined;
      if (live && live.by !== i.deviceId && !i.takeover) {
        return { held: false, holder: { role: live.role, name: null, since: live.since, until: live.until, sameUser: store.sameUser } };
      }
      const since = live && live.by === i.deviceId ? live.since : now;
      const until = new Date(now.getTime() + real.EDIT_LOCK_TTL_SECONDS * 1000);
      store.rows.set(i.consultationId, { by: i.deviceId, role: i.role, since, until });
      return { held: true, since, until, tookOver: !!live && live.by !== i.deviceId };
    }),
    releaseEditLock: vi.fn(async (consultationId: string, deviceId: string) => {
      if (store.fail) throw store.fail;
      const row = store.rows.get(consultationId);
      if (!row || row.by !== deviceId) return { released: false };
      store.rows.delete(consultationId);
      return { released: true };
    }),
  };
});

const audit = vi.hoisted(() => ({ events: [] as Record<string, unknown>[], inflight: [] as Promise<unknown>[] }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    audit.inflight.push(task());
  },
}));
vi.mock("@/services/auditLog", () => ({
  writeAuditEvent: vi.fn(async (event: Record<string, unknown>) => {
    audit.events.push(event);
  }),
}));

import { POST, DELETE } from "./route";
import { acquireEditLock, releaseEditLock, EditLockError } from "@/services/editLockStore";
import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  FIXTURE_STAFF_IDS,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

const A = "a".repeat(32);
const B = "b".repeat(32);
let employee: string;
let admin: string;

beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
  admin = await issueSessionCookie(ADMIN_SESSION);
});

beforeEach(() => {
  store.rows.clear();
  store.now = new Date("2026-10-06T15:00:00.000Z");
  store.fail = null;
  store.sameUser = false;
  audit.events = [];
  vi.mocked(acquireEditLock).mockClear();
  vi.mocked(releaseEditLock).mockClear();
});
afterEach(async () => {
  await Promise.allSettled(audit.inflight.splice(0));
});

async function auditedEvents() {
  await Promise.allSettled(audit.inflight.splice(0));
  return audit.events;
}

const URL_OF = (id = "c1", query = "") => `https://app.local/api/consultations/${id}/editing${query}`;
const params = (id = "c1") => ({ params: Promise.resolve({ id }) });

interface Call {
  cookie?: string;
  device?: string | null;
  body?: unknown;
  rawBody?: string;
  id?: string;
  query?: string;
}

function build(method: string, { cookie = employee, device = A, body, rawBody, id = "c1", query = "" }: Call): NextRequest {
  const headers: Record<string, string> = {};
  if (device !== null) headers["x-device-id"] = device;
  const init: RequestInit = { method, headers };
  if (rawBody !== undefined) init.body = rawBody;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    headers["content-type"] = "application/json";
  }
  if (cookie === "") return new NextRequest(new URL(URL_OF(id, query)), init as ConstructorParameters<typeof NextRequest>[1]);
  return requestWithCookie(URL_OF(id, query), cookie, init);
}

async function post(call: Call = {}) {
  const res = await POST(build("POST", call), params(call.id));
  return { status: res.status, body: await res.json() };
}

async function del(call: Call = {}) {
  const res = await DELETE(build("DELETE", call), params(call.id));
  return { status: res.status, body: await res.json() };
}

describe("acquire / renew / takeover", () => {
  it("first workstation holds it; the second gets held:false with the holder, never its id", async () => {
    const first = await post({ device: A });
    expect(first).toMatchObject({ status: 200, body: { held: true, consultationId: "c1", tookOver: false, ttlSeconds: 90, heartbeatSeconds: 30 } });
    const second = await post({ device: B, cookie: admin });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({
      held: false,
      consultationId: "c1",
      holder: { role: "employee", name: null, since: "2026-10-06T15:00:00.000Z", until: "2026-10-06T15:01:30.000Z", sameUser: false },
      ttlSeconds: 90,
      heartbeatSeconds: 30,
    });
    expect(JSON.stringify(second.body)).not.toContain(A);
  });

  it("PC6: the holder carries sameUser (the person, never an id); the caller's session person is what the store gets", async () => {
    await post({ device: A });
    store.sameUser = true;
    const second = await post({ device: B });
    expect(second.body.holder.sameUser).toBe(true);
    const arg = vi.mocked(acquireEditLock).mock.calls.at(-1)![0] as { userId?: string | null };
    expect(arg.userId).toBe(FIXTURE_STAFF_IDS.employee);
    store.sameUser = false;
    expect((await post({ device: B })).body.holder.sameUser).toBe(false);
  });

  it("a renewal keeps `since` and pushes `until`", async () => {
    await post({ device: A });
    store.now = new Date("2026-10-06T15:00:30.000Z");
    const beat = await post({ device: A });
    expect(beat.body).toMatchObject({ held: true, since: "2026-10-06T15:00:00.000Z", until: "2026-10-06T15:02:00.000Z" });
  });

  it("takeover → the first workstation loses on its next heartbeat", async () => {
    await post({ device: A });
    const take = await post({ device: B, body: { takeover: true } });
    expect(take.body).toMatchObject({ held: true, tookOver: true });
    const beat = await post({ device: A });
    expect(beat.body).toMatchObject({ held: false, holder: { role: "employee" } });
  });

  it("an expired lock is taken by another workstation without takeover", async () => {
    await post({ device: A });
    store.now = new Date("2026-10-06T15:01:31.000Z");
    expect((await post({ device: B })).body).toMatchObject({ held: true, tookOver: false });
  });

  it("the role comes from the JWT, whatever the body says", async () => {
    expect((await post({ cookie: employee, body: { role: "admin" } })).status).toBe(400);
    await post({ cookie: employee, body: {} });
    expect(vi.mocked(acquireEditLock)).toHaveBeenLastCalledWith(expect.objectContaining({ role: "employee" }));
    await post({ cookie: admin, device: B, body: { takeover: true } });
    expect(vi.mocked(acquireEditLock)).toHaveBeenLastCalledWith(expect.objectContaining({ role: "admin", takeover: true }));
  });

  it("an empty body is a plain heartbeat (no takeover)", async () => {
    await post({ rawBody: "" });
    expect(vi.mocked(acquireEditLock)).toHaveBeenLastCalledWith({ consultationId: "c1", deviceId: A, role: "employee", userId: FIXTURE_STAFF_IDS.employee, takeover: false });
  });

  it.each([
    ["not JSON", "{"],
    ["takeover not boolean", JSON.stringify({ takeover: "yes" })],
    ["an array", "[]"],
  ])("invalid body (%s) → 400 invalid_payload, no database", async (_name, rawBody) => {
    const res = await post({ rawBody });
    expect(res).toMatchObject({ status: 400, body: { error: { code: "invalid_payload" } } });
    expect(acquireEditLock).not.toHaveBeenCalled();
  });
});

describe("release", () => {
  it("a foreign DELETE does not remove the lock", async () => {
    await post({ device: A });
    expect((await del({ device: B })).body).toEqual({ released: false, consultationId: "c1" });
    expect(store.rows.has("c1")).toBe(true);
    expect((await del({ device: A })).body).toEqual({ released: true, consultationId: "c1" });
    expect(store.rows.has("c1")).toBe(false);
  });

  it("sendBeacon: POST ?release=1 with the workstation in the query (no headers possible)", async () => {
    await post({ device: A });
    const res = await post({ device: null, query: `?release=1&deviceId=${A}` });
    expect(res.body).toEqual({ released: true, consultationId: "c1" });
    expect(acquireEditLock).toHaveBeenCalledTimes(1);
  });

  it("the query device id is accepted only on a release", async () => {
    expect((await post({ device: null, query: `?deviceId=${A}` })).status).toBe(400);
    expect(acquireEditLock).not.toHaveBeenCalled();
  });
});

describe("refusals", () => {
  it.each([
    ["POST", post],
    ["DELETE", del],
  ] as const)("%s without a session → 401, no database", async (_m, call) => {
    expect((await call({ cookie: "" })).status).toBe(401);
    expect(acquireEditLock).not.toHaveBeenCalled();
    expect(releaseEditLock).not.toHaveBeenCalled();
  });

  it("a tampered cookie → 401", async () => {
    expect((await post({ cookie: `${SESSION_COOKIE_NAME}=not.a.jwt` })).status).toBe(401);
  });

  it.each([
    ["absent", null],
    ["uppercase", "A".repeat(32)],
    ["31 hex", "a".repeat(31)],
    ["33 hex", "a".repeat(33)],
    ["hyphenated uuid", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"],
  ])("X-Device-Id %s → 400 invalid_device_id, no database", async (_name, device) => {
    for (const call of [post, del]) {
      expect(await call({ device })).toMatchObject({ status: 400, body: { error: { code: "invalid_device_id" } } });
    }
    expect(acquireEditLock).not.toHaveBeenCalled();
    expect(releaseEditLock).not.toHaveBeenCalled();
  });

  it("a consultation id the emission would refuse → 400", async () => {
    expect(await post({ id: "x".repeat(101) })).toMatchObject({ status: 400, body: { error: { code: "invalid_consultation_id" } } });
    expect(await post({ id: "   " })).toMatchObject({ status: 400 }); // Next hands the decoded segment
  });

  it.each([
    ["typed", new EditLockError("timeout", "t")],
    ["a bug", new TypeError("boom")],
  ])("database failure (%s) → 503 edit_lock_unavailable on both verbs", async (_name, err) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    store.fail = err;
    expect(await post()).toMatchObject({ status: 503, body: { error: { code: "edit_lock_unavailable" }, consultationId: "c1" } });
    expect(await del()).toMatchObject({ status: 503, body: { error: { code: "edit_lock_unavailable" } } });
    log.mockRestore();
  });
});

describe("audit: only a takeover that displaced someone", () => {
  it("records queue.edit_takeover with the consultation and the session's role", async () => {
    await post({ device: A });
    await post({ device: B, cookie: admin, body: { takeover: true } });
    const events = await auditedEvents();
    expect(events).toEqual([
      expect.objectContaining({
        event: "queue.edit_takeover", outcome: "ok", code: "taken_over", consultation_id: "c1",
        actor_role: "admin", http_status: 200,
      }),
    ]);
  });

  it("a takeover answered 503 is recorded as uncertain (it may still have committed)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    store.fail = new EditLockError("timeout", "t");
    await post({ device: B, body: { takeover: true } });
    await post({ device: B });
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ event: "queue.edit_takeover", outcome: "uncertain", code: "edit_lock_unavailable", consultation_id: "c1" }),
    ]);
    log.mockRestore();
  });

  it("heartbeats, refusals, releases and a takeover of nobody are not recorded", async () => {
    await post({ device: A, body: { takeover: true } });
    await post({ device: A });
    await post({ device: B });
    await post({ device: A, query: `?release=1&deviceId=${A}`, body: { takeover: true } });
    await del({ device: A });
    expect(await auditedEvents()).toEqual([]);
  });
});
