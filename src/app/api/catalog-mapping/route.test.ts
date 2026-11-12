import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({
  getPool: () => ({ query: queryMock }),
}));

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
  EMPLOYEE_SESSION,
  FIXTURE_STAFF_IDS,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

/**
 * D0 added a session guard to every route handler, so these tests now send a
 * genuinely signed cookie. An admin session is used because it satisfies both
 * `requireSession` and `requireAdmin`; the role boundary itself is covered by
 * `proxy.test.ts` and, for the emission-mode asymmetry, by the dedicated
 * employee cases in `src/app/api/emission-mode/route.test.ts`.
 */
let sessionCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

/** Authenticated request builder — same signature as the plain `new Request`. */
function authed(url: string, init: RequestInit = {}) {
  return requestWithCookie(url, sessionCookie, init);
}

/** Employee-session request builder — A-1 coverage: PUT must reject this role. */
function asEmployee(url: string, init: RequestInit = {}) {
  return requestWithCookie(url, employeeCookie, init);
}

const validMapping = {
  items: [{ provetCode: "SERV-CG-01", siigoProductId: "PROD-001" }],
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }],
  version: 1,
  updatedAt: "2026-08-31T00:00:00.000Z",
  documentTypeId: 2372,
  creditNoteDocumentTypeId: 2379,
  sellerId: 62,
  defaultCity: "barranquilla" as string | null,
  defaultFiscalResponsibility: "R-99-PN" as string | null,
  invoicePaymentMode: "contado" as string | null,
  creditPaymentTypeId: null as number | null,
};

const EMPTY_MAPPING = {
  items: [],
  payments: [],
  version: 0,
  updatedAt: "1970-01-01T00:00:00.000Z",
  documentTypeId: null,
  creditNoteDocumentTypeId: null,
  sellerId: null,
  defaultCity: null,
  defaultFiscalResponsibility: null,
  invoicePaymentMode: "contado",
  creditPaymentTypeId: null,
};

/** Build a fake pg row matching what the SELECT/UPDATE...RETURNING queries return. */
function rowOf(mapping: typeof validMapping) {
  return {
    items: mapping.items,
    payments: mapping.payments,
    version: mapping.version,
    document_type_id: mapping.documentTypeId,
    credit_note_document_type_id: mapping.creditNoteDocumentTypeId,
    seller_id: mapping.sellerId,
    default_city: mapping.defaultCity,
    default_fiscal_responsibility: mapping.defaultFiscalResponsibility,
    invoice_payment_mode: mapping.invoicePaymentMode,
    credit_payment_type_id: mapping.creditPaymentTypeId,
    updated_at: new Date(mapping.updatedAt),
  };
}

beforeEach(() => {
  queryMock.mockReset();
});

describe("GET /api/catalog-mapping", () => {
  it("returns the empty default mapping when no row exists yet", async () => {
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
    const res = await GET(authed("http://localhost/api/catalog-mapping"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual(EMPTY_MAPPING);
  });

  it("reads and returns the saved mapping", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(validMapping)] });
    const res = await GET(authed("http://localhost/api/catalog-mapping"));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toEqual(validMapping);
  });

  it("falls back to the empty default with a 503 on any read error — never a silent 200 'no mapping saved' reading", async () => {
    queryMock.mockRejectedValue(new Error("network blip"));
    const res = await GET(authed("http://localhost/api/catalog-mapping"));
    const json = await res.json();
    expect(res.status).toBe(503);
    expect(json).toEqual(EMPTY_MAPPING);
  });
});

/**
 * P4/A2 T2 (docs/PLAN_A2_FACTURA_CREDITO.md §2.1, §2.3). The two columns are
 * read and returned; `credito` cannot be saved until T7 validates it against
 * the Siigo catalog, and until then the PUT never writes them.
 */
describe("/api/catalog-mapping — A2 payment mode (T2)", () => {
  const put = (body: unknown) => PUT(authed("http://localhost/api/catalog-mapping", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));

  it("GET selects both columns and returns 'contado' / null", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(validMapping)] });
    const json = await (await GET(authed("http://localhost/api/catalog-mapping"))).json();
    expect(json).toMatchObject({ invoicePaymentMode: "contado", creditPaymentTypeId: null });
    expect(queryMock.mock.calls[0][0]).toMatch(/invoice_payment_mode, credit_payment_type_id/);
  });

  it.each([["a value outside the enum", "Credito"], ["a NULL", null]])(
    "GET with %s in invoice_payment_mode → 503 with the empty mapping, never an assumed 'contado'",
    async (_label, value) => {
      queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf({ ...validMapping, invoicePaymentMode: value })] });
      const res = await GET(authed("http://localhost/api/catalog-mapping"));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual(EMPTY_MAPPING);
    },
  );

  it("PUT with 'credito' → 409 payment_mode_not_available, in Spanish, before the database, audited as blocked", async () => {
    const res = await put({ ...validMapping, invoicePaymentMode: "credito", creditPaymentTypeId: 7001 });
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.code).toBe("payment_mode_not_available");
    expect(json.error.message).toMatch(/crédito/);
    expect(json).not.toHaveProperty("current");
    expect(queryMock).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 409, code: "payment_mode_not_available" })]);
  });

  it("PUT with a credit payment type id while 'contado' → the same 409: an unvalidated id never reaches the table", async () => {
    const res = await put({ ...validMapping, creditPaymentTypeId: 7001 });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("payment_mode_not_available");
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("PUT 'contado' does not write the two columns; RETURNING reads them back", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 2 })] });
    const res = await put(validMapping);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ version: 2, invoicePaymentMode: "contado", creditPaymentTypeId: null });
    const [sql, params] = queryMock.mock.calls[0];
    const [setClause, returning] = (sql as string).split("RETURNING");
    expect(setClause).not.toMatch(/invoice_payment_mode|credit_payment_type_id/);
    expect(returning).toMatch(/invoice_payment_mode, credit_payment_type_id/);
    expect(params).toHaveLength(8);
  });

  it("PUT of a mapping saved before A2 (no new fields) still saves", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 2 })] });
    const { invoicePaymentMode: _m, creditPaymentTypeId: _p, ...old } = validMapping;
    expect((await put(old)).status).toBe(200);
  });

  it("the 409 version conflict returns the current mapping with both fields, read by the same SELECT", async () => {
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 5 })] });
    const json = await (await put(validMapping)).json();
    expect(json.current).toMatchObject({ version: 5, invoicePaymentMode: "contado", creditPaymentTypeId: null });
    expect(queryMock.mock.calls[1][0]).toMatch(/invoice_payment_mode, credit_payment_type_id/);
  });
});

describe("PUT /api/catalog-mapping — A-1: admin-only", () => {
  it("refuses an employee session with 403 before touching the database — an employee must not change document type/seller/mapping by API", async () => {
    const req = asEmployee("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validMapping),
    });
    const res = await PUT(req);
    const json = await res.json();
    expect(res.status).toBe(403);
    expect(json.error.code).toBe("forbidden");
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe("PUT /api/catalog-mapping — optimistic concurrency", () => {
  it("saves and bumps the version when the client's version matches the server's current version", async () => {
    // The atomic UPDATE...WHERE version=$6 RETURNING succeeds and comes back with version already bumped to 2.
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 2 })] });
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validMapping), // sends version:1
    });
    const res = await PUT(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.version).toBe(2);
    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toMatch(/UPDATE catalog_mapping/);
    expect(sql).toMatch(/WHERE id = 1 AND version = \$6/);
    expect(params[5]).toBe(1); // client's version passed as the WHERE check
    expect(params[6]).toBe("barranquilla");
    expect(params[7]).toBe("R-99-PN");
  });

  it("T9: a city outside the closed list is a 400 and never reaches the database", async () => {
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...validMapping, defaultCity: "Atlantis" }),
    });
    expect((await PUT(req)).status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("T9: a fiscal responsibility outside the closed list is a 400", async () => {
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...validMapping, defaultFiscalResponsibility: "X-1" }),
    });
    expect((await PUT(req)).status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("T9: a mapping saved before 9.9 (no new fields) still saves, as NULL", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, defaultCity: null, defaultFiscalResponsibility: null, version: 2 })] });
    const { defaultCity: _c, defaultFiscalResponsibility: _r, ...old } = validMapping;
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(old),
    });
    expect((await PUT(req)).status).toBe(200);
    const [, params] = queryMock.mock.calls[0];
    expect(params[6]).toBeNull();
    expect(params[7]).toBeNull();
  });

  it("saves the very first mapping when the row is still at version:0", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 1 })] });
    const firstSave = { ...validMapping, version: 0 };
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(firstSave),
    });
    const res = await PUT(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.version).toBe(1);
  });

  it("returns 409 and the server's current mapping when the client's version is stale (another device already saved)", async () => {
    // UPDATE...WHERE version=$6 matches nothing (rowCount 0) because the row is already past the client's version.
    const serverCurrent = { ...validMapping, version: 2, updatedAt: "2026-08-31T05:00:00.000Z" };
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // UPDATE finds no matching row
      .mockResolvedValueOnce({ rowCount: 1, rows: [rowOf(serverCurrent)] }); // follow-up SELECT for `current`
    const staleClientPayload = { ...validMapping, version: 1 }; // this client still thinks it's version:1
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(staleClientPayload),
    });
    const res = await PUT(req);
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.code).toBe("version_conflict");
    expect(json.error.message).toContain("Recargue la página");
    expect(json.current).toEqual(serverCurrent);
    expect(queryMock).toHaveBeenCalledTimes(2); // UPDATE attempt + reconciliation SELECT, never a second write
  });

  it("returns 400 for a schema-invalid mapping without touching the database", async () => {
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: "nope" }),
    });
    const res = await PUT(req);
    expect(res.status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("returns 500 with a Spanish message when the UPDATE itself fails — never the raw database text (F-02)", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    queryMock.mockRejectedValueOnce(new Error("connection terminated"));
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validMapping),
    });
    const res = await PUT(req);
    const json = await res.json();
    expect(res.status).toBe(500);
    expect(json.error.message).not.toContain("connection terminated");
    expect(json.error.message).toMatch(/No se pudo guardar el mapeo/);
    log.mockRestore();
  });

  it("returns 503 when rowCount is 0 and the reconciliation read itself also fails", async () => {
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] }) // UPDATE finds no matching row
      .mockRejectedValueOnce(new Error("network blip")); // reconciliation SELECT fails too
    const req = authed("http://localhost/api/catalog-mapping", {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validMapping),
    });
    const res = await PUT(req);
    const json = await res.json();
    expect(res.status).toBe(503);
    expect(json.error.code).toBe("storage_unavailable");
  });
});
/** Task 3.7 (§7.2-A1) — the events `PUT /api/catalog-mapping` writes after answering. */
describe("PUT /api/catalog-mapping — config audit events", () => {

  const put = (body: unknown = validMapping, cookie = sessionCookie) =>
    PUT(requestWithCookie("http://localhost/api/catalog-mapping", cookie, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }));

  it("saves: same 200 body, event with versionFrom → versionTo and no mapping content", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 2 })] });
    const res = await put();
    expect(res.status).toBe(200);
    expect((await res.json()).version).toBe(2);
    const events = await auditedEvents();
    expect(events).toEqual([{
      event: "config.catalog_mapping", outcome: "ok", actor_role: "admin", http_status: 200, code: "saved",
      detail: { versionFrom: 1, versionTo: 2 }, vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
    expect(JSON.stringify(events)).not.toMatch(/SERV-CG-01|PROD-001|Efectivo|10948|2372|2379|62"/);
  });

  it("409 by version → blocked, with the version the client edited and none of the server's mapping", async () => {
    queryMock
      .mockResolvedValueOnce({ rowCount: 0, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 7 })] });
    expect((await put()).status).toBe(409);
    const events = await auditedEvents();
    expect(events).toEqual([expect.objectContaining({
      outcome: "blocked", http_status: 409, code: "version_conflict", detail: { versionFrom: 1 },
    })]);
    expect(JSON.stringify(events)).not.toMatch(/SERV-CG-01|PROD-001|current/);
  });

  it("400 invalid payload → blocked, no database", async () => {
    expect((await put({ items: "nope" })).status).toBe(400);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 400, code: "invalid_payload" })]);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("500 (the UPDATE may have committed) → uncertain; the message is never recorded", async () => {
    queryMock.mockRejectedValueOnce(new Error("connection terminated"));
    expect((await put()).status).toBe(500);
    const events = await auditedEvents();
    expect(events).toEqual([expect.objectContaining({ outcome: "uncertain", http_status: 500, code: "default" })]);
    expect(JSON.stringify(events)).not.toMatch(/connection terminated/);
  });

  it("an employee's 403 → blocked / forbidden, attributed to the employee", async () => {
    expect((await put(validMapping, employeeCookie)).status).toBe(403);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ actor_role: "employee", outcome: "blocked", code: "forbidden" })]);
  });

  it("GET writes no event", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [rowOf(validMapping)] });
    await GET(requestWithCookie("http://localhost/api/catalog-mapping", sessionCookie));
    expect(await auditedEvents()).toEqual([]);
  });
});

/**
 * Task 3.7 (§7.2-A7) — the PUT runs with an audit writer that THROWS and with
 * one that never answers: the status and the body cannot depend on it.
 */
describe.each(["throws", "hangs"] as const)("PUT /api/catalog-mapping — audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  it("answers exactly as without the audit", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [rowOf({ ...validMapping, version: 2 })] });
    const res = await PUT(requestWithCookie("http://localhost/api/catalog-mapping", sessionCookie, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(validMapping),
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ version: 2 });

  });
});
