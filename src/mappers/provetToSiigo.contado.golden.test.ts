/**
 * A2 · T1 — golden test of the cash ("contado") invoice payload, byte for byte.
 *
 * Characterisation test: it pins what `provetToSiigoInvoice` sends to
 * `POST /v1/invoices` TODAY, before the credit branch (T5) exists. The
 * literals below were captured from the code as of 2026-11-12 and must
 * never be edited to make a later change pass: if one of them goes red,
 * the cash payload changed, and that is the bug (docs/PLAN_A2_FACTURA_CREDITO.md §7).
 *
 * Fixtures are inline on purpose (not `src/mocks`), so a change to the shared
 * mocks cannot move these literals. The clock is fixed at 02:30 UTC, which is
 * still the previous day in Bogotá, so the date literal also pins the
 * America/Bogota rule.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { provetToSiigoInvoice, type ProvetToSiigoOptions } from "./provetToSiigo";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import type { Client, Consultation, Patient } from "@/schemas/provet";
import type { SiigoPaymentType, SiigoProduct } from "@/schemas/siigo";

const mapping: CatalogMapping = {
  items: [{ provetCode: "CONS-01", siigoProductId: "P-CONS" }, { provetCode: "VAC-01", siigoProductId: "P-VAC" }],
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }, { provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5636 }],
  version: 3,
  updatedAt: "2026-11-01T00:00:00.000Z",
  documentTypeId: 2372,
  creditNoteDocumentTypeId: 2379,
  sellerId: 62,
};

const products: SiigoProduct[] = [
  { id: "P-CONS", code: "SG-CONS", name: "Consulta", taxes: [{ id: 13156 }] },
  { id: "P-VAC", code: "SG-VAC", name: "Vacuna", prices: [{ currency_code: "COP", price_list: [{ position: 1, value: 45000 }] }] },
  { id: "P-FALL", code: "SG-FALL", name: "Consulta general" },
];

// H-6 runs against this catalog: both mapped types are cash, so the guard is evaluated and does not fire.
const paymentTypes: SiigoPaymentType[] = [
  { id: 10948, name: "Efectivo", type: "Cartera", active: true, due_date: false },
  { id: 5636, name: "Tarjeta", type: "Cartera", active: true, due_date: false },
];

const opts = (over: Partial<ProvetToSiigoOptions> = {}): ProvetToSiigoOptions => ({
  mapping, siigoProducts: products, siigoPaymentTypes: paymentTypes, mode: "sandbox", documentTypeId: 2372, sellerId: 62, ...over,
});

const personClient: Client = {
  id: "C-1",
  identification: { type: "CC", number: "1020304050" },
  name: "Ana María Pérez",
  email: "ana.perez@example.com",
  address: "Calle 10 #20-30",
  city_key: "bogota",
  phone: "3001234567",
  client_type: "natural",
};

const companyClient: Client = {
  id: "C-2",
  identification: { type: "NIT", number: "900123456-8" },
  name: "Mascotas del Norte S.A.S.",
  email: "facturas@mascotasnorte.co",
  address: "Cra 7 #100-20",
  city_key: "medellin",
  phone: "6041234567",
  client_type: "juridical",
};

const patient: Patient = { id: "PT-1", name: "Toby", species: "Canino", owner_id: "C-1" };

const at = new Date("2026-11-11T15:00:00Z");
const consultation = (over: Partial<Consultation>): Consultation => ({
  id: "1001", client_id: "C-1", patient_id: "PT-1", items: [], subtotal: 0, tax_total: 0, total: 0,
  payment_method: "Efectivo", status: "closed", created_at: at, updated_at: at, ...over,
});

const normal = consultation({
  items: [
    { name: "Consulta general", code: "CONS-01", quantity: 1, unit_price: 50420.17, tax_rate: 0.19, discount: 0 },
    { name: "Consulta control", code: "CONS-01", quantity: 2, unit_price: 21008.4, tax_rate: 0.19, discount: 1000 },
  ],
  subtotal: 91596.64,
  tax_total: 17403.36,
  total: 109000.0,
});

const gift = consultation({
  items: [
    { name: "Consulta general", code: "CONS-01", quantity: 1, unit_price: 50420.17, tax_rate: 0.19, discount: 0 },
    { name: "Vacuna obsequio", code: "VAC-01", quantity: 1, unit_price: 0, tax_rate: 0, discount: 0 },
  ],
  subtotal: 50420.17,
  tax_total: 9579.83,
  total: 60000.0,
});

const fallback = consultation({ items: [], subtotal: 80000, tax_total: 0, total: 80000 });

const nit = consultation({
  client_id: "C-2",
  payment_method: "Tarjeta Crédito",
  items: [{ name: "Consulta general", code: "CONS-01", quantity: 1, unit_price: 100000, tax_rate: 0.19, discount: 0 }],
  subtotal: 100000,
  tax_total: 19000,
  total: 119000,
});

const GOLDEN_NORMAL =
  '{"document":{"id":2372},"date":"2026-11-11","customer":{"person_type":"Person","id_type":"13","identification":"1020304050","branch_office":0,"name":["Ana María","Pérez"],"address":{"address":"Calle 10 #20-30","city":{"country_code":"Co","state_code":"11","city_code":"11001"}},"fiscal_responsibilities":[{"code":"R-99-PN"}],"contacts":[{"first_name":"Ana María","last_name":"Pérez","email":"ana.perez@example.com","phone":{"number":"3001234567"}}]},"seller":62,"items":[{"code":"SG-CONS","description":"Consulta general","quantity":1,"taxes":[{"id":13156}],"taxed_price":60000},{"code":"SG-CONS","description":"Consulta control","quantity":2,"taxes":[{"id":13156}],"taxed_price":24500}],"payments":[{"id":10948,"value":109000}],"stamp":{"send":false},"mail":{"send":false}}';
const GOLDEN_GIFT =
  '{"document":{"id":2372},"date":"2026-11-11","customer":{"person_type":"Person","id_type":"13","identification":"1020304050","branch_office":0,"name":["Ana María","Pérez"],"address":{"address":"Calle 10 #20-30","city":{"country_code":"Co","state_code":"11","city_code":"11001"}},"fiscal_responsibilities":[{"code":"R-99-PN"}],"contacts":[{"first_name":"Ana María","last_name":"Pérez","email":"ana.perez@example.com","phone":{"number":"3001234567"}}]},"seller":62,"items":[{"code":"SG-CONS","description":"Consulta general","quantity":1,"taxes":[{"id":13156}],"taxed_price":60000},{"code":"SG-VAC","description":"Vacuna obsequio","quantity":1,"price":0,"tax_base":45000,"taxpayer":"Company"}],"payments":[{"id":10948,"value":60000}],"stamp":{"send":false},"mail":{"send":false}}';
const GOLDEN_FALLBACK =
  '{"document":{"id":2372},"date":"2026-11-11","customer":{"person_type":"Person","id_type":"13","identification":"1020304050","branch_office":0,"name":["Ana María","Pérez"],"address":{"address":"Calle 10 #20-30","city":{"country_code":"Co","state_code":"11","city_code":"11001"}},"fiscal_responsibilities":[{"code":"R-99-PN"}],"contacts":[{"first_name":"Ana María","last_name":"Pérez","email":"ana.perez@example.com","phone":{"number":"3001234567"}}]},"seller":62,"items":[{"code":"SG-FALL","description":"Consulta Veterinaria General","quantity":1,"taxed_price":80000}],"payments":[{"id":10948,"value":80000}],"stamp":{"send":false},"mail":{"send":false}}';
const GOLDEN_NIT =
  '{"document":{"id":2372},"date":"2026-11-11","customer":{"person_type":"Company","id_type":"31","identification":"900123456","branch_office":0,"name":["Mascotas del Norte S.A.S."],"address":{"address":"Cra 7 #100-20","city":{"country_code":"Co","state_code":"05","city_code":"05001"}},"fiscal_responsibilities":[{"code":"R-99-PN"}],"check_digit":"8","contacts":[{"first_name":"Mascotas del Norte","last_name":"S.A.S.","email":"facturas@mascotasnorte.co","phone":{"number":"6041234567"}}]},"seller":62,"items":[{"code":"SG-CONS","description":"Consulta general","quantity":1,"taxes":[{"id":13156}],"taxed_price":119000}],"payments":[{"id":5636,"value":119000}],"stamp":{"send":true},"mail":{"send":true}}';

describe("provetToSiigoInvoice — contado payload, byte for byte (A2 · T1)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-12T02:30:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("normal consultation, natural person, sandbox", () => {
    expect(JSON.stringify(provetToSiigoInvoice(normal, personClient, patient, opts()))).toBe(GOLDEN_NORMAL);
  });

  it("gift line (price 0 + tax_base from the product's list price)", () => {
    expect(JSON.stringify(provetToSiigoInvoice(gift, personClient, patient, opts()))).toBe(GOLDEN_GIFT);
  });

  it("consultation without lines billed under the configured fallback code", () => {
    const payload = provetToSiigoInvoice(fallback, personClient, patient, opts({ fallbackItemCode: "SG-FALL" }));
    expect(JSON.stringify(payload)).toBe(GOLDEN_FALLBACK);
  });

  it("company with NIT, production (stamp and mail sent)", () => {
    const payload = provetToSiigoInvoice(nit, companyClient, patient, opts({ mode: "production" }));
    expect(JSON.stringify(payload)).toBe(GOLDEN_NIT);
  });
});
