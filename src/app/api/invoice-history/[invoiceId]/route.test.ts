import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

const { fake } = vi.hoisted(() => ({
  fake: {
    log: [] as { sql: string; params?: unknown[] }[],
    rows: [] as Record<string, unknown>[],
    fail: false,
  },
}));
vi.mock("@/services/db", () => ({
  getPool: () => ({
    connect: async () => {
      if (fake.fail) throw new Error("network blip");
      return {
        query: async (sql: string, params?: unknown[]) => {
          fake.log.push({ sql, params });
          return { rows: /^SELECT invoice_id/.test(sql) ? fake.rows : [] };
        },
        release: () => {},
      };
    },
  }),
}));

import * as route from "./route";
import {
  TEST_JWT_SECRET,
  EMPLOYEE_SESSION,
  anonymousRequest,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

const { GET } = route;

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const call = (invoiceId: string, req = requestWithCookie(`http://localhost/api/invoice-history/${encodeURIComponent(invoiceId)}`, cookie)) =>
  GET(req, { params: Promise.resolve({ invoiceId }) });

const row = (over: Record<string, unknown> = {}) => ({
  invoice_id: "a1b2-c3", invoice_number: "FV-12", cufe: "CUFE", status: "Accepted", consultation_id: "4471",
  payment_method: "Efectivo", observations: null, emitted_at: new Date("2026-09-01T10:00:00Z"), patient_name: "Toby",
  form_snapshot: null, created_at: new Date("2026-09-01T10:00:00Z"), stamp_requested: null, document_kind: "invoice",
  target_invoice_id: null, dian_status_raw: null, dian_checked_at: null, dian_errors: null,
  ...over,
});

beforeEach(() => {
  fake.log = [];
  fake.rows = [];
  fake.fail = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/invoice-history/[invoiceId]", () => {
  it("without a session ⇒ 401 and no read", async () => {
    const res = await call("a1b2-c3", anonymousRequest("/api/invoice-history/a1b2-c3"));
    expect(res.status).toBe(401);
    expect(fake.log).toEqual([]);
  });

  it("returns the validated row by id, as a bound parameter", async () => {
    fake.rows = [row()];
    const res = await call("a1b2-c3");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      entry: {
        invoiceId: "a1b2-c3", invoiceNumber: "FV-12", cufe: "CUFE", status: "Accepted", consultationId: "4471",
        paymentMethod: "Efectivo", emittedAt: "2026-09-01T10:00:00.000Z", patientName: "Toby", documentKind: "invoice",
      },
    });
    const select = fake.log.find((q) => /^SELECT/.test(q.sql));
    expect(select?.sql).toMatch(/WHERE invoice_id = \$1$/);
    expect(select?.params).toEqual(["a1b2-c3"]);
  });

  it("an id that is not in the history ⇒ 404 invoice_not_found", async () => {
    const res = await call("ffff");
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("invoice_not_found");
  });

  it("a row that fails validation ⇒ 500 history_entry_invalid (never a partial entry)", async () => {
    fake.rows = [row({ status: "Bogus" })];
    const res = await call("a1b2-c3");
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error.code).toBe("history_entry_invalid");
    expect(json.entry).toBeUndefined();
  });

  it("an id outside the Siigo charset (`_`, `.`) still reaches its row: it is only a bound parameter", async () => {
    fake.rows = [row({ invoice_id: "legacy_1.a" })];
    const res = await call("legacy_1.a");
    expect(res.status).toBe(200);
    expect(fake.log.find((q) => /^SELECT/.test(q.sql))?.params).toEqual(["legacy_1.a"]);
  });

  it.each(["", "   ", "x".repeat(129)])("invalid id %j ⇒ 400 without a read", async (id) => {
    const res = await call(id);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_invoice_id");
    expect(fake.log).toEqual([]);
  });

  it("a database failure ⇒ 503 database_unavailable", async () => {
    fake.fail = true;
    const res = await call("a1b2-c3");
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("database_unavailable");
  });

  it("only GET is exported", () => {
    expect(Object.keys(route).filter((k) => /^[A-Z]+$/.test(k))).toEqual(["GET"]);
  });
});
