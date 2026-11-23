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
  MAPPER_SESSION,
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
  directEmissionEnabled: false,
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
 * P4/A2 T2 + T7 (docs/PLAN_A2_FACTURA_CREDITO.md §2.1, §2.3). GET reads both
 * columns. Since T7 the PUT saves `credito`, but only with a payment type the
 * synced Siigo catalog has active and with `due_date: true`; the id is
 * written only in `credito` (validated), and a mapping without the fields
 * (`reconcileMapping` drops them) keeps the saved mode instead of resetting it.
 */
describe("/api/catalog-mapping — A2 payment mode (T2, T7)", () => {
  const put = (body: unknown, cookie = sessionCookie) => PUT(requestWithCookie("http://localhost/api/catalog-mapping", cookie, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
  const CREDIT_ID = 7001;
  const paymentTypes = [
    { id: 10948, name: "Efectivo", type: "Efectivo", active: true, due_date: false },
    { id: CREDIT_ID, name: "Crédito", type: "Cartera", active: true, due_date: true },
    { id: 7002, name: "Crédito viejo", type: "Cartera", active: false, due_date: true },
    { id: 7003, name: "Sin bandera", type: "Cartera", active: true },
  ];
  const catalogRow = (types: unknown = paymentTypes) => ({
    version: 3, products: [], payment_types: types, document_types: [], sellers: [], synced_at: new Date("2026-11-15T00:00:00Z"),
  });
  const credito = { ...validMapping, invoicePaymentMode: "credito", creditPaymentTypeId: CREDIT_ID };
  /** The saved row as the UPDATE returns it, with the self-joined pre-image. */
  const savedRow = (mapping: typeof validMapping, previous: { mode: string; id: number | null }) => ({
    ...rowOf(mapping), previous_invoice_payment_mode: previous.mode, previous_credit_payment_type_id: previous.id,
  });
  /** Routes the mocked pool by statement: `siigo_catalog` read vs the mapping UPDATE/SELECT. */
  function database(opts: { catalog?: () => unknown; update?: () => unknown }) {
    queryMock.mockImplementation(async (sql: string) => {
      if (/FROM siigo_catalog/.test(sql)) return opts.catalog ? opts.catalog() : { rowCount: 1, rows: [catalogRow()] };
      if (/^\s*UPDATE catalog_mapping/.test(sql)) return opts.update!();
      throw new Error(`unexpected query: ${sql}`);
    });
  }
  const statements = () => queryMock.mock.calls.map(([sql]) => sql as string);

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

  it("T7: PUT 'credito' with an active catalog form with due_date: true → 200; mode and id written; audited with the change", async () => {
    database({ update: () => ({ rowCount: 1, rows: [savedRow({ ...credito, version: 2 }, { mode: "contado", id: null })] }) });
    const res = await put(credito);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ version: 2, invoicePaymentMode: "credito", creditPaymentTypeId: CREDIT_ID });
    expect(json).toMatchObject({ previousInvoicePaymentMode: "contado", previousCreditPaymentTypeId: null });
    expect(json).not.toHaveProperty("previous_invoice_payment_mode");
    const [sql, params] = queryMock.mock.calls.find(([q]) => /UPDATE catalog_mapping/.test(q as string))!;
    expect(sql).toMatch(/invoice_payment_mode = COALESCE\(\$9::text, c\.invoice_payment_mode\)/);
    expect(sql).toMatch(/credit_payment_type_id = CASE WHEN \$9::text = 'credito' THEN \$10::integer ELSE c\.credit_payment_type_id END/);
    expect(params.slice(8, 10)).toEqual(["credito", CREDIT_ID]);
    expect(await auditedEvents()).toEqual([{
      event: "config.catalog_mapping", outcome: "ok", actor_role: "admin", http_status: 200, code: "saved",
      detail: { versionFrom: 1, versionTo: 2, paymentModeFrom: "contado", paymentModeTo: "credito", creditPaymentTypeIdFrom: null, creditPaymentTypeIdTo: CREDIT_ID },
      vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
  });

  it.each([["null", null], ["absent", undefined]])(
    "T7: PUT 'credito' with the id %s → 400 credit_payment_type_required, in Spanish, before any query",
    async (_label, id) => {
      const res = await put({ ...credito, creditPaymentTypeId: id });
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error.code).toBe("credit_payment_type_required");
      expect(json.error.message).toMatch(/forma de pago de crédito/);
      expect(queryMock).not.toHaveBeenCalled();
      expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 400, code: "credit_payment_type_required" })]);
    },
  );

  it.each([
    ["not in the synced catalog", 7999, paymentTypes],
    ["inactive", 7002, paymentTypes],
    ["without due_date: true (cash form)", 10948, paymentTypes],
    ["without the due_date flag", 7003, paymentTypes],
    ["in a catalog never synced (empty)", CREDIT_ID, []],
  ])("T7: PUT 'credito' with a form %s → 400 credit_payment_type_invalid; nothing written", async (_label, id, types) => {
    database({ catalog: () => ({ rowCount: 1, rows: [catalogRow(types)] }) });
    const res = await put({ ...credito, creditPaymentTypeId: id });
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("credit_payment_type_invalid");
    expect(json.error.message).toMatch(/vencimiento/);
    expect(statements().some((q) => /UPDATE/.test(q))).toBe(false);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 400, code: "credit_payment_type_invalid" })]);
  });

  it.each([
    ["the read fails", () => { throw new Error("db down"); }],
    ["the row is missing", () => ({ rowCount: 0, rows: [] })],
    ["the row is corrupt", () => ({ rowCount: 1, rows: [catalogRow("not-an-array")] })],
  ])("T7: PUT 'credito' when the Siigo catalog is unreadable (%s) → 503 payment_catalog_unavailable; nothing written", async (_label, catalog) => {
    database({ catalog });
    const res = await put(credito);
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("payment_catalog_unavailable");
    expect(json.error.message).toMatch(/catálogo de Siigo/);
    expect(JSON.stringify(json)).not.toMatch(/db down/);
    expect(statements().some((q) => /UPDATE/.test(q))).toBe(false);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 503, code: "payment_catalog_unavailable" })]);
  });

  it("T7: PUT 'contado' does not read the catalog and never writes the id (back to contado always works)", async () => {
    database({ update: () => ({ rowCount: 1, rows: [savedRow({ ...validMapping, version: 2, creditPaymentTypeId: CREDIT_ID as number | null }, { mode: "credito", id: CREDIT_ID })] }) });
    const res = await put({ ...validMapping, creditPaymentTypeId: 9999 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ invoicePaymentMode: "contado", creditPaymentTypeId: CREDIT_ID });
    expect(statements().some((q) => /siigo_catalog/.test(q))).toBe(false);
    const [, params] = queryMock.mock.calls[0];
    expect(params.slice(8, 10)).toEqual(["contado", null]);
    expect(await auditedEvents()).toEqual([expect.objectContaining({
      code: "saved", detail: { versionFrom: 1, versionTo: 2, paymentModeFrom: "credito", paymentModeTo: "contado", creditPaymentTypeIdFrom: CREDIT_ID, creditPaymentTypeIdTo: CREDIT_ID },
    })]);
  });

  it("T7: a mapping without the fields (pre-A2 or reconciled) keeps the saved mode: $9 is NULL, the COALESCE keeps the column", async () => {
    database({ update: () => ({ rowCount: 1, rows: [savedRow({ ...credito, version: 2 }, { mode: "credito", id: CREDIT_ID })] }) });
    const { invoicePaymentMode: _m, creditPaymentTypeId: _p, ...old } = validMapping;
    const res = await put(old);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ invoicePaymentMode: "credito", creditPaymentTypeId: CREDIT_ID });
    expect(queryMock.mock.calls[0][1].slice(8, 10)).toEqual([null, null]);
    expect(statements().some((q) => /siigo_catalog/.test(q))).toBe(false);
  });

  it("T7: a save that does not change mode or id keeps the audit detail as before (versions only)", async () => {
    database({ update: () => ({ rowCount: 1, rows: [savedRow({ ...validMapping, version: 2 }, { mode: "contado", id: null })] }) });
    expect((await put(validMapping)).status).toBe(200);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ detail: { versionFrom: 1, versionTo: 2 } })]);
  });

  it("T7: an employee cannot save 'credito' — 403 before the catalog or the table", async () => {
    const res = await put(credito, employeeCookie);
    expect(res.status).toBe(403);
    expect(queryMock).not.toHaveBeenCalled();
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
    expect(sql).toMatch(/WHERE c\.id = 1 AND old\.id = 1 AND c\.version = \$6/);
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

/**
 * Plan D · D3b (docs/PLAN_FACTURAR_DIRECTO.md §2.2) — the «Facturar directo»
 * switch of Ajustes: `catalog_mapping.direct_emission_enabled`. GET returns it
 * (`false` with no row); the PUT is admin-only, an absent field keeps the saved
 * value, and a change is audited with the previous value, the new one and the actor.
 */
describe("/api/catalog-mapping — D3b «Facturar directo» switch", () => {
  const put = (body: unknown, cookie = sessionCookie) => PUT(requestWithCookie("http://localhost/api/catalog-mapping", cookie, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
  const withSwitch = (value: unknown) => ({ ...rowOf(validMapping), direct_emission_enabled: value });

  it("GET with no row → directEmissionEnabled: false", async () => {
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
    expect((await (await GET(authed("http://localhost/api/catalog-mapping"))).json()).directEmissionEnabled).toBe(false);
  });

  it.each([true, false])("GET selects the column and returns it as stored (%s)", async (value) => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [withSwitch(value)] });
    const res = await GET(authed("http://localhost/api/catalog-mapping"));
    expect(res.status).toBe(200);
    expect((await res.json()).directEmissionEnabled).toBe(value);
    expect(queryMock.mock.calls[0][0]).toMatch(/direct_emission_enabled/);
  });

  it.each([["NULL", null], ["a string", "true"]])("GET with %s in the column → 503 with the empty mapping (never read as on)", async (_l, value) => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [withSwitch(value)] });
    const res = await GET(authed("http://localhost/api/catalog-mapping"));
    expect(res.status).toBe(503);
    expect((await res.json()).directEmissionEnabled).toBe(false);
  });

  it("admin PUT turning it on → saved through COALESCE, pre-image echoed, audited with from/to and the actor", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ ...withSwitch(true), version: 2, previous_direct_emission_enabled: false }] });
    const res = await put({ ...validMapping, directEmissionEnabled: true });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ version: 2, directEmissionEnabled: true, previousDirectEmissionEnabled: false });
    expect(json).not.toHaveProperty("previous_direct_emission_enabled");
    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toMatch(/direct_emission_enabled = COALESCE\(\$11::boolean, c\.direct_emission_enabled\)/);
    expect(sql).toMatch(/old\.direct_emission_enabled AS previous_direct_emission_enabled/);
    expect(params[10]).toBe(true);
    expect(await auditedEvents()).toEqual([{
      event: "config.catalog_mapping", outcome: "ok", actor_role: "admin", http_status: 200, code: "saved",
      detail: { versionFrom: 1, versionTo: 2, directEmissionFrom: false, directEmissionTo: true },
      vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
  });

  it("PUT without the field (a mapping from before D3b) → $11 null: the saved value is kept, not reset", async () => {
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ ...withSwitch(true), version: 2, previous_direct_emission_enabled: true }] });
    const res = await put(validMapping);
    expect(res.status).toBe(200);
    expect(queryMock.mock.calls[0][1][10]).toBeNull();
    expect((await auditedEvents())[0]).toMatchObject({ detail: { versionFrom: 1, versionTo: 2 } });
  });

  it("an employee cannot turn it on — 403 before any query, audited as blocked", async () => {
    const res = await put({ ...validMapping, directEmissionEnabled: true }, employeeCookie);
    expect(res.status).toBe(403);
    expect(queryMock).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ actor_role: "employee", outcome: "blocked", code: "forbidden" })]);
  });

  it("PUT with a non-boolean value → 400 invalid_payload, nothing written", async () => {
    const res = await put({ ...validMapping, directEmissionEnabled: "true" });
    expect(res.status).toBe(400);
    expect(queryMock).not.toHaveBeenCalled();
  });
});

/**
 * Rol «mapper»: lee el mapeo y guarda SOLO los ítems. Cualquier otro campo que el cuerpo cambie se rechaza con 403
 * antes del UPDATE; la versión vieja sigue siendo 409 como para administración.
 */
describe("/api/catalog-mapping — rol de mapeo", () => {
  let mapperCookie: string;
  beforeAll(async () => {
    mapperCookie = await issueSessionCookie(MAPPER_SESSION);
  });
  const url = "http://localhost/api/catalog-mapping";
  const asMapper = (init: RequestInit = {}) => requestWithCookie(url, mapperCookie, init);
  const putAs = (cookie: string, body: unknown) =>
    PUT(requestWithCookie(url, cookie, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  const saved = { ...validMapping, directEmissionEnabled: false };
  const savedRow = (m: typeof saved) => ({ ...rowOf(m), direct_emission_enabled: m.directEmissionEnabled });
  const updated = (m: typeof saved) => ({ ...savedRow(m), previous_invoice_payment_mode: "contado", previous_credit_payment_type_id: null, previous_direct_emission_enabled: false });
  function database(update: () => unknown, current: () => unknown = () => ({ rowCount: 1, rows: [savedRow(saved)] })) {
    queryMock.mockImplementation(async (sql: string) => {
      if (/^\s*UPDATE catalog_mapping/.test(sql)) return update();
      if (/FROM catalog_mapping WHERE id = 1/.test(sql)) return current();
      throw new Error(`unexpected query: ${sql}`);
    });
  }
  const updates = () => queryMock.mock.calls.filter(([sql]) => /^\s*UPDATE catalog_mapping/.test(sql as string));

  it("GET: lo lee, igual que recepción", async () => {
    queryMock.mockResolvedValue({ rowCount: 1, rows: [savedRow(saved)] });
    const res = await GET(asMapper());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ items: validMapping.items, sellerId: 62 });
    const asReception = await GET(asEmployee(url));
    expect(asReception.status).toBe(200);
  });

  it("PUT solo con ítems nuevos ⇒ 200, se escribe y queda auditado como «mapper» con su id", async () => {
    const items = [{ provetCode: "SERV-CG-01", siigoProductId: "PROD-001" }, { provetCode: "NUEVO", siigoProductId: "PROD-9" }];
    database(() => ({ rowCount: 1, rows: [updated({ ...saved, items, version: 2 })] }));
    const res = await putAs(mapperCookie, { ...saved, items });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ version: 2, items });
    expect(updates()).toHaveLength(1);
    expect(updates()[0][1][0]).toBe(JSON.stringify(items));
    expect(await auditedEvents()).toEqual([expect.objectContaining({ event: "config.catalog_mapping", outcome: "ok", actor_role: "mapper", actor_user_id: FIXTURE_STAFF_IDS.mapper })]);
  });

  it.each([
    ["el vendedor", { sellerId: 1 }, "vendedor"],
    ["el comprobante de factura", { documentTypeId: 1 }, "comprobante de factura"],
    ["las formas de pago", { payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }] }, "formas de pago"],
    ["el modo a crédito", { invoicePaymentMode: "credito", creditPaymentTypeId: 7001 }, "modo contado/crédito"],
    ["«Facturar directo»", { directEmissionEnabled: true }, "«Facturar directo»"],
  ])("PUT que cambia %s ⇒ 403 mapping_scope_forbidden, sin UPDATE y auditado como bloqueado", async (_what, change, label) => {
    database(() => { throw new Error("no debe escribir"); });
    const res = await putAs(mapperCookie, { ...saved, ...change });
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe("mapping_scope_forbidden");
    expect(json.error.message).toContain(label);
    expect(json.error.message).toMatch(/No se guardó nada/);
    expect(updates()).toHaveLength(0);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 403, actor_role: "mapper" })]);
  });

  it("PUT con la fila guardada ausente ⇒ 503 y nada escrito (nunca se compara contra «nada»)", async () => {
    database(() => { throw new Error("no debe escribir"); }, () => ({ rowCount: 0, rows: [] }));
    const res = await putAs(mapperCookie, { ...saved, items: [] });
    expect(res.status).toBe(503);
    expect(updates()).toHaveLength(0);
  });

  it("PUT cuando la base no responde al leer lo guardado ⇒ 500 opaco y nada escrito", async () => {
    database(() => { throw new Error("no debe escribir"); }, () => { throw new Error("boom"); });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await putAs(mapperCookie, { ...saved, items: [] });
    expect(res.status).toBe(500);
    expect(updates()).toHaveLength(0);
  });

  it("PUT con versión vieja ⇒ 409 version_conflict, igual que para administración", async () => {
    let call = 0;
    database(() => ({ rowCount: 0, rows: [] }), () => (call++ === 0 ? { rowCount: 1, rows: [savedRow(saved)] } : { rowCount: 1, rows: [savedRow({ ...saved, version: 5 })] }));
    const res = await putAs(mapperCookie, { ...saved, version: 1, items: [] });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("version_conflict");
  });

  it("recepción sigue sin poder guardar: 403 forbidden", async () => {
    const res = await putAs(employeeCookie, saved);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
  });
});
