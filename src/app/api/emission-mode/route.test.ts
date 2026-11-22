import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

const { queryMock, releaseMock } = vi.hoisted(() => ({ queryMock: vi.fn(), releaseMock: vi.fn() }));
vi.mock("@/services/db", () => ({
  getPool: () => ({ query: queryMock, connect: async () => ({ query: queryMock, release: releaseMock }) }),
}));

/**
 * Plan PC · PC4 — a one-row `credentials_config` behind the PUT's transaction,
 * answering the statements by their SQL. `null` = no row. The server clock is
 * `SERVER_NOW`, so a test can tell it apart from the body's `updatedAt`.
 */
const SERVER_NOW = new Date("2026-11-19T15:04:05.678Z");
function fakeRow(initial: { mode: string; configured?: unknown } | null) {
  const state = { row: initial ? { configured: {}, updated_at: new Date("2026-11-01T00:00:00Z"), ...initial } : null };
  queryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return { rowCount: 0, rows: [] };
    if (/INSERT INTO credentials_config/.test(sql)) {
      if (state.row) return { rowCount: 0, rows: [] };
      state.row = { mode: params[0] as string, configured: JSON.parse(params[1] as string), updated_at: SERVER_NOW };
      return { rowCount: 1, rows: [state.row] };
    }
    if (/FOR UPDATE/.test(sql)) return state.row ? { rowCount: 1, rows: [{ mode: state.row.mode }] } : { rowCount: 0, rows: [] };
    if (/^UPDATE credentials_config/.test(sql)) {
      state.row = { mode: params[0] as string, configured: JSON.parse(params[1] as string), updated_at: SERVER_NOW };
      return { rowCount: 1, rows: [state.row] };
    }
    throw new Error(`SQL inesperado en el fake: ${sql}`);
  });
  return state;
}

/**
 * Task 3.7 — the audit side of the route (same harness as the claim routes).
 * `after()` becomes "start the task now and keep it"; the writer is a fake, so
 * the audit never consumes the mocked pool's answers.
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

import { GET, PUT } from "./route";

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

const validConfig = {
  mode: "production" as const,
  configured: { partnerId: true, username: true, accessKey: true, clientId: true, clientSecret: true },
  updatedAt: "2026-08-31T00:00:00.000Z",
};

/** PC4 — the PUT body: the config plus the mode the admin's screen showed. */
const putBody = { ...validConfig, expectedMode: "sandbox" as const };
const savedConfig = { ...validConfig, updatedAt: SERVER_NOW.toISOString(), previousMode: "sandbox" };

/** Plan CE · CE2 — the GET also says whether the «solo documento» customer is on (`CUSTOMER_ID_ONLY_ENABLED`, off by default). */
const DEFAULT_CONFIG = { mode: "sandbox", configured: {}, updatedAt: "1970-01-01T00:00:00.000Z", customerIdOnly: false };

function rowOf(config: typeof validConfig) {
  return { mode: config.mode, configured: config.configured, updated_at: new Date(config.updatedAt) };
}

beforeEach(() => {
  queryMock.mockReset();
  releaseMock.mockReset();
});

describe("GET /api/emission-mode", () => {
  it("returns the sandbox default when no row exists yet", async () => {
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
    const res = await GET(authed("http://localhost/api/emission-mode"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual(DEFAULT_CONFIG);
  });

  it("reads and returns the saved config, never containing secret values", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(validConfig)] });
    const res = await GET(authed("http://localhost/api/emission-mode"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual({ ...validConfig, customerIdOnly: false });
    expect(JSON.stringify(json)).not.toMatch(/secret-|access-key-/i);
  });

  /**
   * A 200 carrying the sandbox default when the read actually FAILED is not a
   * harmless fallback: `useEmissionOptions.fetchServerMode` only discards a
   * response when `!res.ok`, so a 200 makes every device overwrite a correctly
   * cached `production` mode with `sandbox` — and `stampSendFor("sandbox")` is
   * false, so real invoices stop being stamped at the DIAN. The credentials
   * page was already written against a 503 contract this route never honoured.
   */
  it("returns 503 (not a silent 200 sandbox) when the read genuinely fails", async () => {
    queryMock.mockRejectedValue(new Error("network blip"));
    const res = await GET(authed("http://localhost/api/emission-mode"));
    const json = await res.json();
    expect(res.status).toBe(503);
    expect(json.error.code).toBe("storage_unavailable");
    expect(json.mode).toBeUndefined();
  });

  it("returns 503 when the stored row is corrupt, instead of pretending it is sandbox", async () => {
    queryMock.mockResolvedValue({
      rowCount: 1,
      rows: [{ mode: "not-a-mode", configured: {}, updated_at: new Date("2026-08-31T00:00:00.000Z") }],
    });
    const res = await GET(authed("http://localhost/api/emission-mode"));
    const json = await res.json();
    expect(res.status).toBe(503);
    expect(json.error.code).toBe("config_corrupt");
  });

  it("still returns a plain 200 sandbox default when the row is simply absent (legitimate first run)", async () => {
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
    const res = await GET(authed("http://localhost/api/emission-mode"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(DEFAULT_CONFIG);
  });

  describe("CE2 — customerIdOnly mirrors CUSTOMER_ID_ONLY_ENABLED (exact `true` only)", () => {
    const before = process.env.CUSTOMER_ID_ONLY_ENABLED;
    afterEach(() => {
      if (before === undefined) delete process.env.CUSTOMER_ID_ONLY_ENABLED;
      else process.env.CUSTOMER_ID_ONLY_ENABLED = before;
    });

    it.each([[undefined, false], ["", false], ["1", false], ["TRUE", false], ["true", true]] as const)("%j ⇒ %s, with and without a saved row", async (value, expected) => {
      if (value === undefined) delete process.env.CUSTOMER_ID_ONLY_ENABLED;
      else process.env.CUSTOMER_ID_ONLY_ENABLED = value;
      queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
      expect((await (await GET(authed("http://localhost/api/emission-mode"))).json()).customerIdOnly).toBe(expected);
      queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(validConfig)] });
      expect(await (await GET(authed("http://localhost/api/emission-mode"))).json()).toEqual({ ...validConfig, customerIdOnly: expected });
    });

    it("a failed read is still a 503 without the flag (the client keeps its last confirmed value)", async () => {
      process.env.CUSTOMER_ID_ONLY_ENABLED = "true";
      queryMock.mockRejectedValue(new Error("network blip"));
      const json = await (await GET(authed("http://localhost/api/emission-mode"))).json();
      expect(json.customerIdOnly).toBeUndefined();
    });
  });
});

describe("PUT /api/emission-mode", () => {
  const send = (body: unknown) => PUT(authed("http://localhost/api/emission-mode", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));

  it("PC4 — matching expectedMode: writes in one transaction under FOR UPDATE with the server's clock", async () => {
    fakeRow({ mode: "sandbox" });
    const res = await send(putBody);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(savedConfig);
    const sqls = queryMock.mock.calls.map(([sql]) => String(sql));
    expect(sqls[0]).toBe("BEGIN");
    expect(sqls.at(-1)).toBe("COMMIT");
    expect(sqls.some((q) => /SELECT mode FROM credentials_config WHERE id = 1 FOR UPDATE/.test(q))).toBe(true);
    const update = queryMock.mock.calls.find(([sql]) => /^UPDATE credentials_config/.test(String(sql)));
    expect(update?.[0]).toMatch(/updated_at = date_trunc\('milliseconds', now\(\)\)/);
    // The body's updatedAt is accepted and ignored: it is never a parameter.
    expect(update?.[1]).toEqual([validConfig.mode, JSON.stringify(validConfig.configured)]);
    expect(releaseMock).toHaveBeenCalled();
  });

  it("PC4 — a body without expectedMode is a 400, before the database", async () => {
    const res = await send(validConfig);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_payload");
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("PC4 — an expectedMode outside the enum is a 400", async () => {
    expect((await send({ ...validConfig, expectedMode: "prod" })).status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("PC4 — the body's updatedAt is optional (accepted and ignored)", async () => {
    fakeRow({ mode: "sandbox" });
    const { updatedAt: _ignored, ...withoutClock } = putBody;
    const res = await send(withoutClock);
    expect(res.status).toBe(200);
    expect((await res.json()).updatedAt).toBe(SERVER_NOW.toISOString());
  });

  it("PC4 — stale expectedMode ⇒ 409 emission_mode_conflict naming the mode in force; the row is intact and the transaction rolled back", async () => {
    const state = fakeRow({ mode: "production" });
    const res = await send({ ...validConfig, mode: "sandbox", expectedMode: "sandbox" });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "emission_mode_conflict", message: expect.stringContaining("Producción") },
      currentMode: "production",
    });
    expect(state.row?.mode).toBe("production");
    const sqls = queryMock.mock.calls.map(([sql]) => String(sql));
    expect(sqls).toContain("ROLLBACK");
    expect(sqls).not.toContain("COMMIT");
    expect(sqls.some((q) => /^UPDATE/.test(q))).toBe(false);
  });

  it("PC4 — no row + expectedMode null ⇒ 200, the row is created (previousMode null)", async () => {
    const state = fakeRow(null);
    const res = await send({ ...validConfig, expectedMode: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...savedConfig, previousMode: null });
    expect(state.row?.mode).toBe("production");
    const insert = queryMock.mock.calls.find(([sql]) => /INSERT INTO credentials_config/.test(String(sql)));
    expect(insert?.[0]).toMatch(/ON CONFLICT \(id\) DO NOTHING/);
  });

  it("PC4 — no row + expectedMode 'sandbox' ⇒ 409 (currentMode null), nothing created", async () => {
    fakeRow(null);
    const res = await send(putBody);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "emission_mode_conflict" }, currentMode: null });
    expect(queryMock.mock.calls.map(([sql]) => String(sql))).toContain("ROLLBACK");
  });

  it("PC4 — a row + expectedMode null ⇒ 409 with the mode in force", async () => {
    fakeRow({ mode: "sandbox" });
    const res = await send({ ...validConfig, expectedMode: null });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ currentMode: "sandbox" });
  });

  it("PC4 — a stored mode outside the enum ⇒ 503 config_corrupt, nothing written", async () => {
    const state = fakeRow({ mode: "nope" });
    const res = await send(putBody);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("config_corrupt");
    expect(state.row?.mode).toBe("nope");
  });

  it("returns 400 for a schema-invalid config without touching the database", async () => {
    const res = await send({ mode: "nope" });
    expect(res.status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("returns 500 when the write fails, and the connection is discarded", async () => {
    queryMock.mockRejectedValue(new Error("connection terminated"));
    const res = await send(putBody);
    expect(res.status).toBe(500);
    // F-02 — the raw database text stays in the server log.
    expect((await res.json()).error.message).not.toContain("connection terminated");
    expect(releaseMock).toHaveBeenCalledWith(true);
  });

  it("F-02 — a body that is not JSON is a 400 in Spanish, not a 500 with the parser's English text", async () => {
    const req = authed("http://localhost/api/emission-mode", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: "{no-json",
    });
    const res = await PUT(req);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_payload");
  });
});
/**
 * The asymmetry, asserted from the HANDLER — not only from `proxy.test.ts`.
 *
 * `proxy.test.ts` proves the edge layer lets an employee GET this route and
 * refuses their PUT. It cannot prove the handler agrees, because it never runs
 * the handler. Without the two cases below, applying `requireAdmin` to the GET
 * by mistake would leave all 9 proxy tests green while every reception
 * device silently fell back to `sandbox` — `stampSendFor("sandbox")` is false,
 * so the clinic would emit invoices that are never stamped at the DIAN and have
 * no legal validity. Both sides are asserted: one alone leaves half blind.
 */
describe("GET/PUT /api/emission-mode — role asymmetry enforced by the handler itself", () => {
  it("lets an EMPLOYEE read the emission mode, so the client never defaults to sandbox", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(validConfig)] });
    const res = await GET(await sessionRequest("/api/emission-mode", EMPLOYEE_SESSION));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ...validConfig, customerIdOnly: false });
  });

  it("refuses an EMPLOYEE PUT with 403 — PUT is what flips the account into DIAN production", async () => {
    const res = await PUT(
      await sessionRequest("/api/emission-mode", EMPLOYEE_SESSION, { method: "PUT", body: validConfig }),
    );
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({
      error: { code: "forbidden", message: "Se requiere rol de administrador." },
    });
  });

  it("refuses the employee PUT before touching the database — no partial write", async () => {
    queryMock.mockReset();
    await PUT(await sessionRequest("/api/emission-mode", EMPLOYEE_SESSION, { method: "PUT", body: validConfig }));
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("refuses an anonymous GET with 401, not an anonymous read of the emission mode", async () => {
    const res = await GET(anonymousRequest("/api/emission-mode"));
    expect(res.status).toBe(401);
  });
});

/** Task 3.7 (§7.2-A1) — the events `PUT /api/emission-mode` writes after answering. */
describe("PUT /api/emission-mode — config audit events", () => {

  const put = (body: unknown = putBody, cookie = sessionCookie) =>
    PUT(requestWithCookie("http://localhost/api/emission-mode", cookie, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }));

  it("saves: same 200 body, event with the mode before and after and nothing else", async () => {
    fakeRow({ mode: "sandbox" });
    const res = await put();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(savedConfig);
    expect(await auditedEvents()).toEqual([{
      event: "config.emission_mode", outcome: "ok", actor_role: "admin", http_status: 200, code: "saved",
      detail: { from: "sandbox", to: "production" }, vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
  });

  it("PC4 — first save on an empty table: from null", async () => {
    fakeRow(null);
    expect((await put({ ...validConfig, expectedMode: null })).status).toBe(200);
    expect((await auditedEvents())[0]).toMatchObject({ outcome: "ok", detail: { from: null, to: "production" } });
  });

  it("PC4 — 409 emission_mode_conflict → blocked, no mode recorded", async () => {
    fakeRow({ mode: "production" });
    expect((await put()).status).toBe(409);
    const [event] = await auditedEvents();
    expect(event).toEqual(expect.objectContaining({ outcome: "blocked", http_status: 409, code: "emission_mode_conflict" }));
    expect(event).not.toHaveProperty("detail");
  });

  it("PC4 — 503 config_corrupt (rolled back) → blocked", async () => {
    fakeRow({ mode: "nope" });
    expect((await put()).status).toBe(503);
    expect((await auditedEvents())[0]).toEqual(expect.objectContaining({ outcome: "blocked", http_status: 503, code: "config_corrupt" }));
  });

  it("400 invalid payload → blocked, no mode recorded, no database", async () => {
    expect((await put({ mode: "nope" })).status).toBe(400);
    const [event] = await auditedEvents();
    expect(event).toEqual(expect.objectContaining({ outcome: "blocked", http_status: 400, code: "invalid_payload" }));
    expect(event).not.toHaveProperty("detail");
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("500 (the upsert may have committed) → uncertain, no mode", async () => {
    queryMock.mockRejectedValueOnce(new Error("boom"));
    expect((await put()).status).toBe(500);
    const [event] = await auditedEvents();
    expect(event).toEqual(expect.objectContaining({ outcome: "uncertain", http_status: 500, code: "default" }));
    expect(event).not.toHaveProperty("detail");
  });

  it("an employee's 403 → blocked / forbidden", async () => {
    const employee = await issueSessionCookie(EMPLOYEE_SESSION);
    expect((await put(validConfig, employee)).status).toBe(403);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ actor_role: "employee", outcome: "blocked", code: "forbidden" })]);
  });

  it("GET writes no event", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(validConfig)] });
    await GET(requestWithCookie("http://localhost/api/emission-mode", sessionCookie));
    expect(await auditedEvents()).toEqual([]);
  });
});

/**
 * Task 3.7 (§7.2-A7) — the PUT runs with an audit writer that THROWS and with
 * one that never answers: the status and the body cannot depend on it.
 */
describe.each(["throws", "hangs"] as const)("PUT /api/emission-mode — audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  it("answers exactly as without the audit", async () => {
    fakeRow({ mode: "sandbox" });
    const res = await PUT(requestWithCookie("http://localhost/api/emission-mode", sessionCookie, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(putBody),
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ mode: "production" });

  });
});
