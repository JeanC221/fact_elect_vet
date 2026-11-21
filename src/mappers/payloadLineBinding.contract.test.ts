import { describe, it, expect } from "vitest";
import { checkPayloadLinesAgainstRows } from "./payloadLineBinding";
import { buildQueueFromProvet } from "./provetToQueue";
import { buildInvoicePayloadFromQuickEdit, type QuickEditDetail } from "./consultationQueue";
import { snapshotMapping, type CatalogMapping } from "./catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";
import type { ProvetInvoiceRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";

/**
 * Task 10.25 — contract: the server's re-derivation must accept exactly what
 * the browser mapper builds from the same rows. Raw `/invoicerow/` rows go
 * through `buildQueueFromProvet` and `buildInvoicePayloadFromQuickEdit` (the
 * drawer's path) and the result through `checkPayloadLinesAgainstRows` with
 * the mapping as "Guardar" stores it. A change to `toSiigoLine` or
 * `provetToSiigoInvoice` that the binding does not follow fails here.
 */
const B = "https://api.provet.test/api/0.1";
const products: SiigoProduct[] = [
  { id: "p-cg", code: "CG", name: "Consulta", taxes: [{ id: 13156 }], prices: [{ price_list: [{ position: 1, value: 9000 }] }] },
  { id: "p-ex", code: "EX", name: "Exento", taxes: [] },
  { id: "p-fb", code: "FB", name: "Respaldo", taxes: [] },
] as SiigoProduct[];
const base: CatalogMapping = {
  items: [
    { provetCode: "100", siigoProductId: "p-cg" },
    { provetCode: "101", siigoProductId: "p-ex" },
    { provetCode: "ROW-77", siigoProductId: "p-ex" },
  ],
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }],
  version: 1, updatedAt: "2026-10-12T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1,
};
const mapping = snapshotMapping(base, products, "FB");

const row = (id: number, item: string | null, quantity: number, sum: number): ProvetInvoiceRowRaw => ({
  url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/18/`, item: item === null ? null : `${B}/item/${item}/`, name: `Fila ${id}`,
  quantity, price: 0, price_with_vat: 0, vat_percentage: 0, sum: 0, sum_vat: 0, sum_total: sum, credited_invoicerow: null,
});
const invoice = (total: number): ProvetInvoiceRaw => ({
  id: "18", url: `${B}/invoice/18/`, status: "3", total, total_vat: 0, total_with_vat: total,
  consultation: "1", credit_note: false, countersale: false, original_consultation: null, client: "CL-1", invoice_number: "11260000018",
});
const consultation = {
  id: "1", client: "CL-1", patients: ["P-1"], consultation_items: [], invoice: null, status: "finished",
  started: null, finished: "2026-10-12T10:00:00Z", ended: null, created: "2026-10-12T09:00:00Z", modified: "2026-10-12T11:00:00Z",
};
const client = {
  id: "CL-1", url: null, firstname: "María", lastname: "García", organization_name: "", customer_type: "natural",
  id_number: "1234567890", vat_number: null, email: "m@test.co", street_address: "Calle 1", city: "Barranquilla", country: null,
};
const values = {
  name: "María García", identificationType: "CC" as const, identificationNumber: "1234567890", email: "m@test.co",
  phone: "3000000000", paymentMethod: "Efectivo", paidAmount: 0, netConfirmed: false,
  address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
};

function drawerPayload(rows: ProvetInvoiceRowRaw[], total: number, enforceTotalMatch = true) {
  const [q] = buildQueueFromProvet([consultation] as never, [client] as never, [], [invoice(total)], [], rows);
  const detail: QuickEditDetail = { ...q, paymentMethodOptions: [], createdAt: q.createdAt, clientName: q.clientName, paymentMethod: "" };
  return buildInvoicePayloadFromQuickEdit([], [], [], "C-1", values, {
    mapping, siigoProducts: products, mode: "sandbox", documentTypeId: 1, sellerId: 1, fallbackItemCode: "FB",
  }, detail, { enforceTotalMatch })!;
}

describe("checkPayloadLinesAgainstRows ≡ the browser mapper (10.25 contract)", () => {
  it("taxed, exempt, repeated, fractional-quantity, gift and ROW- rows", () => {
    const rows = [
      row(1, "100", 1, 50000), row(2, "101", 0.05, 31.57), row(3, "100", 2, 33333.333),
      row(4, "100", 1, 0), row(77, null, 1, 1200),
    ];
    const total = 50000 + 31.57 + 33333.33 + 1200;
    const payload = drawerPayload(rows, total);
    expect(payload.items).toHaveLength(5);
    expect(checkPayloadLinesAgainstRows(payload.items, rows, total, mapping.items)).toEqual({ ok: true });
  });

  it("no rows: the fallback line for Provet's total", () => {
    // The drawer refuses it first (no rows against a non-zero header is a
    // `TotalMismatchError`); the line's shape is checked without that gate.
    expect(() => drawerPayload([], 80000)).toThrow(/no coincide/);
    const payload = drawerPayload([], 80000, false);
    expect(payload.items).toHaveLength(1);
    expect(checkPayloadLinesAgainstRows(payload.items, [], 80000, mapping.items)).toEqual({ ok: true });
  });
});
