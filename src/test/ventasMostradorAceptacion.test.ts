import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

/**
 * Plan V · V1.7 (docs/PLAN_VENTAS_MOSTRADOR.md) — acceptance: the clinic's six counter sales (ventas de mostrador,
 * $174.100 in total) show up in «Listas por facturar» and each one becomes a Siigo invoice payload in the mock.
 *
 * The amounts are NOT the clinic's real sales: `medir-mostrador` output stays out of git and Jean has not pasted
 * it, so nothing is invented as «real». The six fixtures reproduce the MEASURED SHAPES (H-2 `countersale: true`
 * with no consultation, H-3 eleven-digit number, H-4 one to six rows with Σ `sum_total` = `total_with_vat`, one
 * client with no phone) with synthetic amounts that add up to 174 100. When Jean pastes the real figures, only
 * `SALES` changes. The $0 `504` line (H-11) is covered by `counterSaleToQueue.test.ts`; V6.2 changes how it is emitted.
 *
 * Path under test: Provet read (mocked) → `GET /api/consultations` (real mapper, cutoff and queue-state cross)
 * → filter «Listas» (`filterByQueueFilter("closed")`) → the drawer's mapper → `siigoInvoicePayloadSchema`.
 */
vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});
vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return {
    ...actual,
    fetchConsultations: vi.fn(), fetchClientsByIds: vi.fn(), fetchPatientsByIds: vi.fn(),
    fetchQueueInvoices: vi.fn(), fetchPhoneNumbersByClients: vi.fn(), fetchInvoiceRowsForInvoices: vi.fn(),
  };
});
vi.mock("@/services/provetCounterSales", () => ({ fetchCounterSales: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: vi.fn() }));
vi.mock("@/services/queueStateStore", async () => {
  const actual = await vi.importActual<typeof import("@/services/queueStateStore")>("@/services/queueStateStore");
  return {
    ...actual,
    readQueueState: vi.fn(async (ids: readonly string[]) => ({
      serverNow: ids.length ? new Date("2026-11-20T15:00:00.000Z") : null,
      rows: new Map(ids.map((id) => [id, { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null }])),
      billingStartAt: null,
    })),
  };
});
vi.mock("@/services/claimReconciler", () => ({
  runClaimReconciliation: vi.fn(async () => ({})),
  readSiigoRequestCap: vi.fn(async () => 12),
}));
vi.mock("@/services/siigoInvoiceIndex", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoInvoiceIndex")>("@/services/siigoInvoiceIndex");
  return { ...actual, siigoInvoiceIndex: { read: vi.fn(async () => ({ state: "unavailable", snapshot: null })), clear: vi.fn() } };
});

import { GET } from "@/app/api/consultations/route";
import { getProvetAccessToken } from "@/services/provetAuth";
import { fetchConsultations, fetchClientsByIds, fetchPatientsByIds, fetchQueueInvoices, fetchPhoneNumbersByClients, fetchInvoiceRowsForInvoices } from "@/services/provetApi";
import { fetchCounterSales } from "@/services/provetCounterSales";
import { queueReadCache } from "@/services/queueReadCache";
import { queueCutoffFacts } from "@/services/queueStateCross";
import { invoiceRowCache } from "@/services/invoiceRowCache";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, provetClientRawSchema } from "@/schemas/provetApi";
import { filterByQueueFilter, countByQueueFilter } from "@/mappers/queueFilters";
import { buildInvoicePayloadFromQuickEdit, buildQuickEditDetailFromQueueRow, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { identityItemCatalog } from "@/mocks/siigo";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import { TEST_JWT_SECRET, ADMIN_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(ADMIN_SESSION);
});

const B = "https://api.provet.test/api/0.1";
/** Synthetic amounts (see header). Σ = 174 100. `lines` = [item code, sum_total]; Σ lines = `total`. */
const SALES = [
  { id: "5101", number: "11260000101", client: "1", total: 45000, lines: [["311", 30000], ["312", 15000]] },
  { id: "5102", number: "11260000102", client: "2", total: 32500, lines: [["311", 32500]] },
  { id: "5103", number: "11260000103", client: "3", total: 28000, lines: [["320", 10000], ["321", 8000], ["322", 5000], ["323", 3000], ["324", 1500], ["325", 500]] },
  { id: "5104", number: "11260000104", client: "4", total: 38600, lines: [["330", 38600]] },
  { id: "5105", number: "11260000105", client: "5", total: 20000, lines: [["311", 12000], ["340", 8000]] },
  { id: "5106", number: "11260000106", client: "6", total: 10000, lines: [["340", 10000]] },
] as const;
const REAL_TOTAL = 174100;

const invoices = SALES.map((s) => provetInvoiceRawSchema.parse({
  id: s.id, url: `${B}/invoice/${s.id}/`, status: "3", total: s.total, total_vat: 0, total_with_vat: s.total,
  consultation: null, original_consultation: null, credit_note: false, countersale: true,
  client: `${B}/client/${s.client}/`, invoice_number: s.number, invoice_date: "2026-11-19T15:00:00Z", modified: "2026-11-19T15:05:00Z",
}));
const rows = SALES.flatMap((s) => s.lines.map(([item, sum], i) => provetInvoiceRowRawSchema.parse({
  url: `${B}/invoicerow/${s.id}${i}/`, invoice: `${B}/invoice/${s.id}/`, item: `${B}/item/${item}/`, name: `Ítem ${item}`,
  quantity: 1, price: sum, sum_total: sum,
})));
const clients = SALES.map((s) => provetClientRawSchema.parse({
  id: s.client, url: `${B}/client/${s.client}/`, firstname: `Cliente${s.client}`, lastname: "Mostrador", organization_name: "",
  customer_type: null, id_number: `10203040${s.client}0`, vat_number: null, email: `c${s.client}@example.com`, street_address: "Calle 1", city: "Bogotá",
}));

beforeEach(() => {
  queueReadCache.clear(); invoiceRowCache.clear(); queueCutoffFacts.clear(); vi.clearAllMocks();
  vi.mocked(getProvetAccessToken).mockResolvedValue("tok");
  vi.mocked(fetchConsultations).mockResolvedValue([]);
  vi.mocked(fetchClientsByIds).mockResolvedValue([]);
  vi.mocked(fetchPatientsByIds).mockResolvedValue([]);
  vi.mocked(fetchQueueInvoices).mockResolvedValue([]);
  vi.mocked(fetchPhoneNumbersByClients).mockResolvedValue([]);
  vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([]);
  vi.mocked(fetchCounterSales).mockResolvedValue({ finalized: invoices, drafts: [], clients, phones: [], rows });
});

async function queueRows(): Promise<ConsultationQueueRow[]> {
  const res = await GET(requestWithCookie("http://localhost/api/consultations", cookie));
  expect(res.status).toBe(200);
  const json = await res.json();
  // The wire carries dates as strings; the client revives them (as `ConsultationQueue` does).
  return json.rows.map((r: ConsultationQueueRow) => ({ ...r, createdAt: new Date(r.createdAt) }));
}

describe("V1.7 — las 6 ventas de mostrador ($174.100)", () => {
  it("fixtures: seis ventas, Σ = $174.100", () => {
    expect(SALES).toHaveLength(6);
    expect(SALES.reduce((s, x) => s + x.total, 0)).toBe(REAL_TOTAL);
    for (const s of SALES) expect(s.lines.reduce((t, [, v]) => t + v, 0)).toBe(s.total);
  });

  it("aparecen las seis en «Listas por facturar», con el número de factura como id y sin consulta", async () => {
    const all = await queueRows();
    expect(all).toHaveLength(6);
    const listas = filterByQueueFilter(all, "closed");
    expect(listas.map((r) => r.id).sort()).toEqual(SALES.map((s) => s.number).sort());
    expect(listas.reduce((sum, r) => sum + r.total, 0)).toBe(REAL_TOTAL);
    expect(listas.every((r) => r.consultationId === null && r.provetStatus === "closed")).toBe(true);
    expect(listas.every((r) => r.totalMismatch === null && !r.fullyReversed)).toBe(true);
    expect(countByQueueFilter(all)).toMatchObject({ closed: 6, all: 6, siigo: 0, outside: 0, zero: 0, pending: 0 });
  });

  it("cada fila trae sus líneas con `sum_total` verbatim (ninguna descartada)", async () => {
    const byNumber = new Map((await queueRows()).map((r) => [r.id, r]));
    for (const s of SALES) {
      const r = byNumber.get(s.number)!;
      expect(r.items.map((i) => [i.code, i.lineTotal])).toEqual(s.lines.map(([c, v]) => [c, v]));
    }
  });

  it("cada venta produce un payload de Siigo válido (mock, sandbox): líneas = pagos = total; Σ = $174.100", async () => {
    const codes = SALES.flatMap((s) => s.lines.map(([c]) => c));
    const { items, products } = identityItemCatalog(codes);
    const mapping: CatalogMapping = {
      items, payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-11-20T00:00:00.000Z",
      documentTypeId: 2372, creditNoteDocumentTypeId: 2379, sellerId: 62,
    };
    const values = {
      name: "Cliente Mostrador", identificationType: "CC" as const, identificationNumber: "1020304050", email: "c@example.com", phone: "3000000000",
      paymentMethod: "Efectivo", paidAmount: 0, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "bogota", fiscalResponsibility: "R-99-PN",
    };
    let grand = 0;
    for (const r of filterByQueueFilter(await queueRows(), "closed")) {
      const detail = buildQuickEditDetailFromQueueRow(r, mapping);
      const payload = buildInvoicePayloadFromQuickEdit([], [], [], r.id, values, {
        mapping, siigoProducts: products, mode: "sandbox", documentTypeId: 2372, sellerId: 62,
        siigoPaymentTypes: [{ id: 10948, name: "Efectivo", type: "Cartera", active: true, due_date: false }],
      }, detail);
      expect(payload, r.id).toBeDefined();
      const parsed = siigoInvoicePayloadSchema.parse(payload);
      const itemsTotal = parsed.items.reduce((s, i) => s + (i.taxed_price ?? 0) * i.quantity, 0);
      const paid = parsed.payments.reduce((s, p) => s + p.value, 0);
      expect(Math.round(itemsTotal * 100), r.id).toBe(Math.round(r.total * 100));
      expect(Math.round(paid * 100), r.id).toBe(Math.round(r.total * 100));
      expect(parsed.stamp?.send).toBe(false);
      grand += paid;
    }
    expect(Math.round(grand)).toBe(REAL_TOTAL);
  });
});
