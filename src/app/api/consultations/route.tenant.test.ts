import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import {
  provetConsultationRawSchema,
  provetClientRawSchema,
  provetPatientRawSchema,
  provetInvoiceRawSchema,
  provetInvoiceRowRawSchema,
  type ProvetInvoiceRaw,
  type ProvetInvoiceRowRaw,
} from "@/schemas/provetApi";

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});

import { GET } from "./route";
import { buildQueueFromProvet } from "@/mappers/provetToQueue";
import { getProvetAccessToken } from "@/services/provetAuth";
import { TEST_JWT_SECRET, ADMIN_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

/**
 * Task 2.10 — the queue against a fake Provet behind the global `fetch`: the
 * REAL fetchers and the REAL mapper run, so what is counted is what would go
 * over the wire and what is compared is what the screen would show.
 *
 * Window: consultations 7 (ordinary 50 + a PARTIAL credit note 60), 9
 * (ordinary 80 + a FULL credit note 90, last modified long ago) and 11 (no
 * invoice yet). `history` adds N ordinaries of consultations outside the
 * window, each with one row, and one credit note in 100 — what made H-1's
 * `invoice__in` ceiling (800) count the clinic's whole history.
 */
const B = "https://provet.example/api/0.1";
const CONSULTATIONS = ["7", "9", "11"].map((id) =>
  provetConsultationRawSchema.parse({
    id, url: `${B}/consultation/${id}/`, client: `${B}/client/1/`, patients: [`${B}/patient/2/`],
    status: "finished", created: "2026-10-01T09:00:00Z", modified: "2026-10-01T10:00:00Z", finished: "2026-10-01T10:00:00Z",
  }),
);
const CLIENTS = [provetClientRawSchema.parse({ id: 1, url: `${B}/client/1/`, firstname: "Ana", lastname: "Ruiz", organization_name: "", id_number: "123" })];
const PATIENTS = [provetPatientRawSchema.parse({ id: 2, url: `${B}/patient/2/`, client: `${B}/client/1/`, name: "Rex", species: "Canino" })];
const invoice = (id: string, over: Record<string, unknown>) =>
  provetInvoiceRawSchema.parse({ id, url: `${B}/invoice/${id}/`, status: 3, consultation: null, credit_note: false, ...over });
const row = (n: string, invoiceId: string, sum: number, over: Record<string, unknown> = {}) =>
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/${n}/`, invoice: `${B}/invoice/${invoiceId}/`, item: `${B}/item/${n}/`, name: `I${n}`, quantity: 1, sum_total: sum, ...over });
const WINDOW_INVOICES = [
  invoice("50", { consultation: `${B}/consultation/7/`, total_with_vat: 300 }),
  invoice("60", { original_consultation: `${B}/consultation/7/`, credit_note: true, total_with_vat: -100 }),
  invoice("80", { consultation: `${B}/consultation/9/`, total_with_vat: 40 }),
  invoice("90", { original_consultation: `${B}/consultation/9/`, credit_note: true, total_with_vat: -40 }),
];
const WINDOW_ROWS = [
  row("501", "50", 100),
  row("502", "50", 200),
  row("601", "60", -100, { quantity: -1, credited_invoicerow: `${B}/invoicerow/501/` }),
  row("801", "80", 40),
  row("901", "90", -40, { quantity: -1, credited_invoicerow: `${B}/invoicerow/801/` }),
];
const lastSegment = (rel: string | null | undefined) => rel?.split("/").filter(Boolean).pop() ?? null;

function fakeTenant({ history = 0, honorFilters = true, consultations = CONSULTATIONS } = {}) {
  const invoices: ProvetInvoiceRaw[] = [...WINDOW_INVOICES];
  const rows: ProvetInvoiceRowRaw[] = [...WINDOW_ROWS];
  for (let i = 0; i < history; i++) {
    invoices.push(invoice(`H${i}`, { consultation: `${B}/consultation/old-${i}/`, total_with_vat: 50 }));
    rows.push(row(`H${i}`, `H${i}`, 50));
    if (i % 100 === 0) {
      invoices.push(invoice(`HNC${i}`, { original_consultation: `${B}/consultation/old-${i}/`, credit_note: true, total_with_vat: -50 }));
    }
  }
  const calls: URL[] = [];
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = new URL(String(input));
    calls.push(url);
    const q = url.searchParams;
    let results: unknown[];
    if (url.pathname.endsWith("/consultation/")) results = consultations;
    else if (url.pathname.endsWith("/client/")) results = CLIENTS;
    else if (url.pathname.endsWith("/patient/")) results = PATIENTS;
    else if (url.pathname.endsWith("/phonenumber/")) results = [];
    else if (url.pathname.endsWith("/invoicerow/")) {
      const ids = (q.get("invoice__in") ?? "").split(",");
      results = honorFilters ? rows.filter((r) => ids.includes(lastSegment(r.invoice) ?? "")) : rows;
    } else {
      const ids = q.get("consultation__in")?.split(",");
      results = invoices.filter((i) =>
        !honorFilters ||
        ((!ids || ids.includes(lastSegment(i.consultation) ?? "")) &&
          (!q.has("credit_note__is") || i.credit_note === (q.get("credit_note__is") === "true"))));
    }
    const pageNo = Number(q.get("page") ?? "1");
    const size = Number(q.get("page_size") ?? "50");
    const slice = results.slice((pageNo - 1) * size, pageNo * size);
    const next = pageNo * size < results.length
      ? (() => { const n = new URL(url); n.searchParams.set("page", String(pageNo + 1)); return n.toString(); })()
      : null;
    return new Response(JSON.stringify({ count: results.length, next, previous: null, results: slice }), {
      status: 200, headers: { "Content-Type": "application/json" },
    });
  });
  return { calls, invoices, rows };
}
const byPath = (calls: URL[]) => {
  const out: Record<string, number> = {};
  for (const u of calls) out[u.pathname] = (out[u.pathname] ?? 0) + 1;
  return out;
};
const invoiceCalls = (calls: URL[]) => calls.filter((u) => u.pathname.endsWith("/invoice/"));
const rowCalls = (calls: URL[]) => calls.filter((u) => u.pathname.endsWith("/invoicerow/"));
/** JSON round-trip: what the client receives (dates as strings). */
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v));

const fetchMock = vi.fn();
let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(ADMIN_SESSION);
});
const get = async () => {
  const res = await GET(requestWithCookie("http://localhost/api/consultations", cookie));
  return { status: res.status, json: await res.json() };
};

const savedBaseUrl = process.env.PROVET_BASE_URL;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
  process.env.PROVET_BASE_URL = B;
  vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  if (savedBaseUrl === undefined) delete process.env.PROVET_BASE_URL;
  else process.env.PROVET_BASE_URL = savedBaseUrl;
});

describe("GET /api/consultations — task 2.10 (invoices and rows scoped to the window)", () => {
  it("never requests the whole /invoice/: every invoice read carries consultation__in or credit_note__is", async () => {
    const { calls } = fakeTenant({ history: 50 });
    expect((await get()).status).toBe(200);
    expect(invoiceCalls(calls)).toHaveLength(2);
    for (const u of invoiceCalls(calls)) {
      expect(u.searchParams.has("consultation__in") || u.searchParams.get("credit_note__is") === "true").toBe(true);
      expect(u.searchParams.has("modified__gte")).toBe(false);
    }
    const consultationIn = invoiceCalls(calls).find((u) => u.searchParams.has("consultation__in"))!;
    expect(consultationIn.searchParams.get("consultation__in")!.split(",").sort()).toEqual(["11", "7", "9"]);
  });

  it("invoice__in carries only the window's invoices and their credit notes", async () => {
    const { calls } = fakeTenant({ history: 5_000 });
    await get();
    expect(rowCalls(calls)).toHaveLength(1);
    expect(rowCalls(calls)[0].searchParams.get("invoice__in")!.split(",").sort()).toEqual(["50", "60", "80", "90"]);
  });

  it("N = 50 vs N = 5.000 invoices outside the window → same calls, same rows", async () => {
    const small = fakeTenant({ history: 50 });
    const a = await get();
    fetchMock.mockReset();
    const big = fakeTenant({ history: 5_000 });
    const b = await get();
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(byPath(big.calls)).toEqual(byPath(small.calls));
    expect(b.json.rows).toEqual(a.json.rows);
  });

  it("more than 800 historical invoices no longer break the queue (H-1's ceiling now counts the window)", async () => {
    fakeTenant({ history: 5_000 });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.json.count).toBe(3);
  });

  it("same rows as the old whole-table join (every invoice, every row)", async () => {
    const { invoices, rows } = fakeTenant({ history: 1_200 });
    const res = await get();
    const before = buildQueueFromProvet(CONSULTATIONS, CLIENTS, PATIENTS, invoices, [], rows);
    expect(res.json.rows).toEqual(asJson(before));
    const [c7, c9, c11] = res.json.rows;
    expect(c7).toMatchObject({ id: "7", total: 300, hasCreditNote: true, fullyReversed: false });
    expect(c7.items.map((i: { lineTotal: number }) => i.lineTotal)).toEqual([100, 200]);
    expect(c9).toMatchObject({ id: "9", total: 40, hasCreditNote: true, fullyReversed: true });
    expect(c11).toMatchObject({ id: "11", total: 0, hasCreditNote: false, items: [] });
  });

  it("a Provet that ignores every filter yields the same rows", async () => {
    fakeTenant({ history: 300 });
    const honoured = await get();
    fetchMock.mockReset();
    fakeTenant({ history: 300, honorFilters: false });
    const ignored = await get();
    expect(ignored.status).toBe(200);
    expect(ignored.json.rows).toEqual(honoured.json.rows);
  });

  it("an empty window asks /invoice/ and /invoicerow/ nothing", async () => {
    const { calls } = fakeTenant({ history: 50, consultations: [] });
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.json.rows).toEqual([]);
    expect(invoiceCalls(calls)).toHaveLength(0);
    expect(rowCalls(calls)).toHaveLength(0);
  });

  it("more than 800 consultations IN the window still fail loud (502), never a truncated batch", async () => {
    const many = Array.from({ length: 801 }, (_, i) =>
      provetConsultationRawSchema.parse({ id: `W${i}`, status: "finished", created: "2026-10-01T09:00:00Z", modified: "2026-10-01T10:00:00Z" }),
    );
    fakeTenant({ consultations: many });
    const res = await get();
    expect(res.status).toBe(502);
    expect(res.json.error.code).toBe("consultation_batch_too_large");
    expect(res.json.rows).toEqual([]);
  });
});
