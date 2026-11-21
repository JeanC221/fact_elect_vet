import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import {
  provetConsultationRawSchema,
  provetClientRawSchema,
  provetPatientRawSchema,
  provetInvoiceRawSchema,
  provetInvoiceRowRawSchema,
  provetPhoneNumberRawSchema,
  type ProvetInvoiceRaw,
  type ProvetInvoiceRowRaw,
} from "@/schemas/provetApi";

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});
// Task 6.10 — the post-response reconciliation is covered in route.test.ts; here only Provet is on the wire.
vi.mock("@/services/queueReconcileTrigger", () => ({ scheduleQueueReconciliation: vi.fn() }));
// F.6 — this suite stubs `fetch` for Provet; the Siigo index must not consume it.
vi.mock("@/services/siigoInvoiceIndex", async () => ({
  ...(await vi.importActual<typeof import("@/services/siigoInvoiceIndex")>("@/services/siigoInvoiceIndex")),
  siigoInvoiceIndex: { read: vi.fn(async () => ({ state: "unavailable", snapshot: null })), clear: vi.fn() },
}));
// Task 5.5 — likewise the claims cross (route.test.ts): no claim, no history, no lock → every row PENDIENTE.
vi.mock("@/services/queueStateStore", async () => ({
  ...(await vi.importActual<typeof import("@/services/queueStateStore")>("@/services/queueStateStore")),
  readQueueState: vi.fn(async (ids: readonly string[]) => ({
    serverNow: ids.length ? new Date() : null,
    billingStartAt: null,
    rows: new Map(ids.map((id) => [id, { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null }])),
  })),
}));

import { GET } from "./route";
import { buildQueueFromProvet } from "@/mappers/provetToQueue";
import { getProvetAccessToken } from "@/services/provetAuth";
import { invoiceRowCache } from "@/services/invoiceRowCache";
import { queueReadCache } from "@/services/queueReadCache";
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
  provetInvoiceRawSchema.parse({ id, url: `${B}/invoice/${id}/`, status: 3, consultation: null, credit_note: false, countersale: false, invoice_number: String(11260000000 + (Number(id) || 0)), ...over });
const row = (n: string, invoiceId: string, sum: number, over: Record<string, unknown> = {}) =>
  provetInvoiceRowRawSchema.parse({ url: `${B}/invoicerow/${n}/`, invoice: `${B}/invoice/${invoiceId}/`, item: `${B}/item/${n}/`, name: `I${n}`, quantity: 1, sum_total: sum, ...over });
const WINDOW_INVOICES = [
  invoice("50", { consultation: `${B}/consultation/7/`, total_with_vat: 300 }),
  invoice("60", { original_consultation: `${B}/consultation/7/`, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", total_with_vat: -100 }),
  invoice("80", { consultation: `${B}/consultation/9/`, total_with_vat: 40 }),
  invoice("90", { original_consultation: `${B}/consultation/9/`, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", total_with_vat: -40 }),
];
const WINDOW_ROWS = [
  row("501", "50", 100),
  row("502", "50", 200),
  row("601", "60", -100, { quantity: -1, credited_invoicerow: `${B}/invoicerow/501/` }),
  row("801", "80", 40),
  row("901", "90", -40, { quantity: -1, credited_invoicerow: `${B}/invoicerow/801/` }),
];
const lastSegment = (rel: string | null | undefined) => rel?.split("/").filter(Boolean).pop() ?? null;

function fakeTenant({ history = 0, honorFilters = true, consultations = CONSULTATIONS, strangers = 0 } = {}) {
  // `strangers`: clients/patients/phones of other people, never referenced by the window.
  const clients = [...CLIENTS];
  const patients = [...PATIENTS];
  const phones: unknown[] = [{ id: "1", url: `${B}/phonenumber/1/`, client: `${B}/client/1/`, phone_number: "3001112233" }];
  for (let i = 0; i < strangers; i++) {
    const id = 1000 + i;
    clients.push(provetClientRawSchema.parse({ id, url: `${B}/client/${id}/`, firstname: `X${i}`, lastname: "Y", organization_name: "", id_number: String(id) }));
    patients.push(provetPatientRawSchema.parse({ id: id + 50_000, url: `${B}/patient/${id + 50_000}/`, client: `${B}/client/${id}/`, name: `P${i}`, species: "Felino" }));
    phones.push({ id: String(id), url: `${B}/phonenumber/${id}/`, client: `${B}/client/${id}/`, phone_number: `300${i}` });
  }
  const idsOf = (v: string | null) => (v ?? "").split(",");
  const invoices: ProvetInvoiceRaw[] = [...WINDOW_INVOICES];
  const rows: ProvetInvoiceRowRaw[] = [...WINDOW_ROWS];
  for (let i = 0; i < history; i++) {
    invoices.push(invoice(`H${i}`, { consultation: `${B}/consultation/old-${i}/`, total_with_vat: 50 }));
    rows.push(row(`H${i}`, `H${i}`, 50));
    if (i % 200 === 0) {
      invoices.push(invoice(`HNC${i}`, { original_consultation: `${B}/consultation/old-${i}/`, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", total_with_vat: -50 }));
    }
  }
  const calls: URL[] = [];
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = new URL(String(input));
    calls.push(url);
    const q = url.searchParams;
    let results: unknown[];
    if (url.pathname.endsWith("/consultation/")) results = consultations;
    else if (url.pathname.endsWith("/client/")) {
      results = honorFilters ? clients.filter((c) => idsOf(q.get("id__in")).includes(String(c.id))) : clients;
    } else if (url.pathname.endsWith("/patient/")) {
      results = honorFilters ? patients.filter((p) => idsOf(q.get("id__in")).includes(String(p.id))) : patients;
    } else if (url.pathname.endsWith("/phonenumber/")) {
      results = honorFilters
        ? phones.filter((ph) => idsOf(q.get("client__in")).includes(lastSegment((ph as { client: string }).client) ?? ""))
        : phones;
    }
    else if (url.pathname.endsWith("/invoicerow/")) {
      const ids = (q.get("invoice__in") ?? "").split(",");
      results = honorFilters ? rows.filter((r) => ids.includes(lastSegment(r.invoice) ?? "")) : rows;
    } else {
      const ids = q.get("consultation__in")?.split(",");
      results = invoices.filter((i) =>
        !honorFilters ||
        ((!ids || ids.includes(lastSegment(i.consultation) ?? "")) &&
          (!q.has("credit_note__is") || i.credit_note === (q.get("credit_note__is") === "true")) &&
          // V1.4 — `countersale__is` is MEDIDO as honoured (H-2); the counter-sales reads carry no consultation ids.
          (!q.has("countersale__is") || i.countersale === (q.get("countersale__is") === "true"))));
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
  return { calls, invoices, rows, clients, patients, phones };
}
const byPath = (calls: URL[]) => {
  const out: Record<string, number> = {};
  for (const u of calls) out[u.pathname] = (out[u.pathname] ?? 0) + 1;
  return out;
};
/** V1.4 — the counter-sales reads (`countersale__is`) are a separate scope; these tests are about the consultations'. */
const invoiceCalls = (calls: URL[]) =>
  calls.filter((u) => u.pathname.endsWith("/invoice/") && !u.searchParams.has("countersale__is"));
const rowCalls = (calls: URL[]) => calls.filter((u) => u.pathname.endsWith("/invoicerow/"));
/** JSON round-trip: what the client receives (dates as strings). */
const asJson = (v: unknown) => JSON.parse(JSON.stringify(v));

const fetchMock = vi.fn();
let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(ADMIN_SESSION);
});
/** Cold read: each call is a fresh fake tenant, never the 2.15 cache. */
const get = async () => {
  queueReadCache.clear();
  invoiceRowCache.clear();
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

  it("corte C: a Draft ordinary invoice costs no /invoicerow/ id and its consultation is not billable", async () => {
    const { calls, invoices } = fakeTenant({ history: 50 });
    const i80 = invoices.findIndex((i) => i.id === "80");
    invoices[i80] = { ...invoices[i80], status: "0" };
    const { status, json } = await get();
    expect(status).toBe(200);
    expect(rowCalls(calls)[0].searchParams.get("invoice__in")!.split(",").sort()).toEqual(["50", "60", "90"]);
    // V2.2 — row key: Finalized ⇒ invoice number; draft ⇒ `borrador-<invoice id>`; no invoice ⇒ `consulta-<id>`.
    const byId = new Map((json.rows as { id: string; provetStatus: string }[]).map((r) => [r.id, r.provetStatus]));
    expect(byId.get("borrador-80")).toBe("pending");
    expect(byId.get("11260000050")).toBe("closed");
    expect(byId.get("consulta-11")).toBe("pending");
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
    const { invoices, rows, clients, patients, phones } = fakeTenant({ history: 1_200, strangers: 300 });
    const res = await get();
    const before = buildQueueFromProvet(
      CONSULTATIONS, clients, patients, invoices,
      phones.map((p) => provetPhoneNumberRawSchema.parse(p)), rows,
    );
    expect(res.json.rows).toEqual(asJson(before.map((r) => ({ ...r, queueState: { state: "PENDIENTE", reason: null, message: null }, externalMatch: null }))));
    const [c7, c9, c11] = res.json.rows;
    expect(c7).toMatchObject({ id: "11260000050", consultationId: "7", invoiceId: "50", total: 300, hasCreditNote: true, fullyReversed: false });
    expect(c7.items.map((i: { lineTotal: number }) => i.lineTotal)).toEqual([100, 200]);
    expect(c9).toMatchObject({ id: "11260000080", consultationId: "9", invoiceId: "80", total: 40, hasCreditNote: true, fullyReversed: true });
    expect(c11).toMatchObject({ id: "consulta-11", consultationId: "11", invoiceId: null, total: 0, hasCreditNote: false, items: [] });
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

  it("more than 4,000 consultations IN the window still fail loud (502), never a truncated batch", async () => {
    const many = Array.from({ length: 4_001 }, (_, i) =>
      provetConsultationRawSchema.parse({ id: `W${i}`, status: "finished", created: "2026-10-01T09:00:00Z", modified: "2026-10-01T10:00:00Z" }),
    );
    fakeTenant({ consultations: many });
    const res = await get();
    expect(res.status).toBe(502);
    expect(res.json.error.code).toBe("consultation_batch_too_large");
    expect(res.json.rows).toEqual([]);
  });
});

const childCalls = (calls: URL[]) =>
  calls.filter((u) => /\/(client|patient|phonenumber)\/$/.test(u.pathname));

describe("GET /api/consultations — task 2.11 (clients, patients and phones by id)", () => {
  it("asks for the ids the window references, never a whole table, never windowed", async () => {
    const { calls } = fakeTenant({ strangers: 200 });
    expect((await get()).status).toBe(200);
    const [client, patient, phone] = ["/client/", "/patient/", "/phonenumber/"].map(
      (p) => calls.filter((u) => u.pathname.endsWith(p)),
    );
    expect(client).toHaveLength(1);
    expect(client[0].searchParams.get("id__in")).toBe("1");
    expect(patient).toHaveLength(1);
    expect(patient[0].searchParams.get("id__in")).toBe("2");
    expect(phone).toHaveLength(1);
    expect(phone[0].searchParams.get("client__in")).toBe("1");
    expect(phone[0].searchParams.has("id__in")).toBe(false);
    for (const u of childCalls(calls)) expect(u.searchParams.has("modified__gte")).toBe(false);
  });

  it("N = 50 vs N = 5.000 other clients → same calls, same rows (phone included)", async () => {
    const small = fakeTenant({ strangers: 50 });
    const a = await get();
    fetchMock.mockReset();
    const big = fakeTenant({ strangers: 5_000 });
    const b = await get();
    expect(byPath(big.calls)).toEqual(byPath(small.calls));
    expect(b.json.rows).toEqual(a.json.rows);
    expect(a.json.rows[0]).toMatchObject({ clientName: "Ana Ruiz", patientName: "Rex", phone: "3001112233" });
  });

  it("a Provet that ignores the id filters yields the same rows", async () => {
    fakeTenant({ strangers: 100 });
    const honoured = await get();
    fetchMock.mockReset();
    fakeTenant({ strangers: 100, honorFilters: false });
    const ignored = await get();
    expect(ignored.json.rows).toEqual(honoured.json.rows);
  });

  it("an empty window asks clients, patients and phones nothing", async () => {
    const { calls } = fakeTenant({ consultations: [] });
    expect((await get()).status).toBe(200);
    expect(childCalls(calls)).toHaveLength(0);
  });
});
