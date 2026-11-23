import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

const { queryMock, releaseMock } = vi.hoisted(() => ({ queryMock: vi.fn(), releaseMock: vi.fn() }));
vi.mock("@/services/db", () => ({
  getPool: () => ({ connect: async () => ({ query: queryMock, release: releaseMock }) }),
}));

/** The SELECT among BEGIN / SET LOCAL / SELECT / COMMIT. */
const selectCall = () => {
  const call = queryMock.mock.calls.find(([sql]) => String(sql).startsWith("SELECT"));
  if (!call) throw new Error("no SELECT was sent");
  return call as [string, unknown[]];
};

import { GET } from "./route";
import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  EMPLOYEE_SESSION,
  issueSessionCookie,
  requestWithCookie,
  anonymousRequest,
  FIXTURE_STAFF_IDS,
} from "@/test/sessionRequest";

let adminCookie: string;
let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  adminCookie = await issueSessionCookie(ADMIN_SESSION);
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const BASE = "http://localhost/api/audit-events";
const get = (query = "", cookie = adminCookie) => GET(requestWithCookie(`${BASE}${query}`, cookie));

function dbRow(id: number, extra: Record<string, unknown> = {}) {
  return {
    id: String(id),
    occurred_at: new Date(Date.UTC(2026, 9, 4, 15, 0, id % 60)),
    event: "claim.admin_release",
    outcome: "ok",
    actor_role: "admin",
    http_status: 200,
    code: "released",
    consultation_id: "C-1",
    document_id: "INV-1",
    related_id: null,
    amount_cents: "150000",
    detail: { previousStatus: "unknown" },
    vercel_id: "iad1::abc",
    actor_name: "Ana Pérez",
    ...extra,
  };
}

beforeEach(() => {
  process.env.VAT_CHECK_VIEWER_ID = FIXTURE_STAFF_IDS.admin; // the fixture admin is the one account that sees invoice.vat_check
  queryMock.mockReset();
  releaseMock.mockReset();
  queryMock.mockResolvedValue({ rows: [] });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("GET /api/audit-events — access", () => {
  it("refuses an employee with 403 in the handler too (defense in depth behind proxy.ts), without reading the table", async () => {
    const res = await get("", employeeCookie);
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("forbidden");
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("refuses an anonymous caller with 401", async () => {
    const res = await GET(anonymousRequest("/api/audit-events"));
    expect(res.status).toBe(401);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("answers an admin with 200, newest first, default limit 50 (51 read to know about a next page)", async () => {
    queryMock.mockResolvedValue({ rows: [dbRow(9), dbRow(8)] });
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.count).toBe(2);
    expect(body.nextCursor).toBeNull();
    expect(body.events[0]).toEqual({
      id: "9",
      occurredAt: "2026-10-04T15:00:09.000Z",
      event: "claim.admin_release",
      outcome: "ok",
      actorRole: "admin",
      httpStatus: 200,
      code: "released",
      consultationId: "C-1",
      documentId: "INV-1",
      relatedId: null,
      amountCents: 150000,
      detail: { previousStatus: "unknown" },
      actorName: "Ana Pérez",
    });
    expect(JSON.stringify(body)).not.toContain("vercel");
    expect(queryMock.mock.calls.map(([q]) => String(q).split(/\s/)[0])).toEqual(["BEGIN", "SET", "SELECT", "COMMIT"]);
    expect(queryMock.mock.calls[1][0]).toBe("SET LOCAL statement_timeout = 5000");
    expect(releaseMock).toHaveBeenCalledWith();
    const [sql, params] = selectCall();
    expect(sql).toMatch(/ORDER BY a\.id DESC\s+LIMIT \$1$/);
    expect(sql).not.toMatch(/WHERE/);
    expect(params).toEqual([51]);
  });
});

describe("GET /api/audit-events — filters", () => {
  it("combines every filter into one parameterized query (values never in the SQL text)", async () => {
    const res = await get(
      "?since=2026-10-01T00:00:00-05:00&event=claim&consultationId=C-77&before=120&limit=200",
    );
    expect(res.status).toBe(200);
    const [sql, params] = selectCall();
    expect(sql).toContain(
      "WHERE a.occurred_at >= $1 AND starts_with(a.event, $2) AND a.consultation_id = $3 AND a.id < $4::bigint",
    );
    expect(sql).toMatch(/LIMIT \$5$/);
    expect(params).toEqual([new Date("2026-10-01T05:00:00Z"), "claim", "C-77", "120", 201]);
    for (const value of ["C-77", "claim'", "120"]) expect(sql).not.toContain(value);
  });

  it("treats the event filter as a literal prefix: `_` is not a LIKE wildcard", async () => {
    await get("?event=credit_note_claim");
    const [sql, params] = selectCall();
    expect(sql).not.toMatch(/LIKE/i);
    expect(params[0]).toBe("credit_note_claim");
  });

  it("returns a cursor when there is another page: the id of the last event shown", async () => {
    queryMock.mockResolvedValue({ rows: [dbRow(30), dbRow(29), dbRow(28)] });
    const body = await (await get("?limit=2")).json();
    expect(body.events.map((e: { id: string }) => e.id)).toEqual(["30", "29"]);
    expect(body.count).toBe(2);
    expect(body.nextCursor).toBe("29");
  });

  it.each([
    ["unknown key", "?evnt=claim"],
    ["repeated key", "?event=claim&event=auth"],
    ["limit over 200", "?limit=201"],
    ["limit 0", "?limit=0"],
    ["limit not a number", "?limit=ten"],
    ["since without offset", "?since=2026-10-01T00:00:00"],
    ["since not a date", "?since=yesterday"],
    ["since with an offset Date cannot parse", "?since=2026-10-01T00:00:00%2B99:99"],
    ["event with SQL", "?event=claim%27%20OR%201%3D1"],
    ["event upper case", "?event=Claim"],
    ["blank consultationId", "?consultationId=%20%20"],
    ["cursor 0", "?before=0"],
    ["cursor not digits", "?before=12a"],
    ["cursor beyond bigint", "?before=9999999999999999999"],
  ])("rejects %s with 400 and never reads the table", async (_label, query) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_query");
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/audit-events — database down", () => {
  it("answers 503 with no `events` key — never an empty list — and logs only the SQLSTATE", async () => {
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.startsWith("SELECT")) {
        throw Object.assign(new Error("canceling statement due to statement timeout password=secret"), { code: "57014" });
      }
      return { rows: [] };
    });
    const res = await get("?event=invoice");
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({
      error: { code: "audit_unavailable", message: expect.any(String) },
    });
    expect(body).not.toHaveProperty("events");
    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).toContain("57014");
    expect(logged).not.toContain("secret");
    // A failed read rolls back and discards the connection instead of pooling it.
    expect(queryMock.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
    expect(releaseMock).toHaveBeenCalledWith(true);
  });
});

describe("GET /api/audit-events — invoice.vat_check lo ve solo una cuenta", () => {
  const HIDDEN = "NOT starts_with(a.event, $1)";

  it("la cuenta de VAT_CHECK_VIEWER_ID lee todo: no se añade ninguna exclusión", async () => {
    await get();
    const [sql, params] = selectCall();
    expect(sql).not.toContain("NOT starts_with");
    expect(params).toEqual([51]);
  });

  it("otra cuenta de administración: el evento se excluye en la consulta (y la paginación sigue cuadrando)", async () => {
    process.env.VAT_CHECK_VIEWER_ID = "00000000-0000-4000-8000-000000000000";
    await get("?event=invoice&limit=10");
    const [sql, params] = selectCall();
    expect(sql).toContain(`WHERE ${HIDDEN.replace("$1", "$1")} AND starts_with(a.event, $2)`);
    expect(params).toEqual(["invoice.vat_check", "invoice", 11]);
  });

  it.each([["sin definir", undefined], ["vacía", ""], ["no es un id de usuario", "jean@correo.co"]])(
    "VAT_CHECK_VIEWER_ID %s → nadie lo ve (falla cerrado)",
    async (_name, value) => {
      if (value === undefined) delete process.env.VAT_CHECK_VIEWER_ID;
      else process.env.VAT_CHECK_VIEWER_ID = value;
      await get();
      const [sql, params] = selectCall();
      expect(sql).toContain(HIDDEN);
      expect(params).toEqual(["invoice.vat_check", 51]);
    },
  );
});
