import { describe, it, expect } from "vitest";
import { checkPayloadLinesAgainstRows } from "./payloadLineBinding";
import { buildQueueFromProvet } from "./provetToQueue";
import { buildInvoicePayloadFromQuickEdit, type QuickEditDetail } from "./consultationQueue";
import { snapshotMapping, type CatalogMapping } from "./catalogMapping";
import { findUnmappedItems, UnmappedItemError } from "./provetToSiigo";
import { OnlyNonBillableItemsError, withoutOmittableLines } from "./nonBillableItems";
import { isZeroTotalClosed } from "./queueZeroTotal";
import { queueReasonView } from "./queueReasonView";
import type { ConsultationQueueRow } from "./consultationQueue";
import type { SiigoProduct } from "@/schemas/siigo";
import type { ProvetInvoiceRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";

/**
 * V6.2 (PLAN_VENTAS_MOSTRADOR §3 P6, H-11, D-5) — «CONTROL Y CORTE DE PUNTOS» (ítem 504) at $0 is left out of
 * the Siigo payload of a mixed invoice, and the server's line binding (10.25) follows the browser. The item is
 * NOT mapped in Siigo here on purpose: that is the clinic's case, and before V6.2 the $0 line blocked the whole
 * invoice as «sin mapear». Same browser → server path as `payloadLineBinding.contract.test.ts`.
 */
const B = "https://api.provet.test/api/0.1";
const products: SiigoProduct[] = [
  { id: "p-cg", code: "CG", name: "Consulta", taxes: [{ id: 13156 }], prices: [{ price_list: [{ position: 1, value: 9000 }] }] },
  { id: "p-fb", code: "FB", name: "Respaldo", taxes: [] },
] as SiigoProduct[];
const base: CatalogMapping = {
  items: [{ provetCode: "100", siigoProductId: "p-cg" }],
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }],
  version: 1, updatedAt: "2026-10-12T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1,
};
const mapping = snapshotMapping(base, products, "FB");
const options = { mapping, siigoProducts: products, mode: "sandbox" as const, documentTypeId: 1, sellerId: 1, fallbackItemCode: "FB" };

const row = (id: number, item: string, sum: number): ProvetInvoiceRowRaw => ({
  url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/18/`, item: `${B}/item/${item}/`, name: item === "504" ? "CONTROL Y CORTE DE PUNTOS" : `Fila ${id}`,
  quantity: 1, price: 0, price_with_vat: 0, vat_percentage: 0, sum: 0, sum_vat: 0, sum_total: sum, credited_invoicerow: null,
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
function queueRow(rows: ProvetInvoiceRowRaw[], total: number) {
  return buildQueueFromProvet([consultation] as never, [client] as never, [], [invoice(total)], [], rows)[0];
}
function drawerPayload(rows: ProvetInvoiceRowRaw[], total: number, enforceTotalMatch = true) {
  const q = queueRow(rows, total);
  const detail: QuickEditDetail = { ...q, paymentMethodOptions: [], createdAt: q.createdAt, clientName: q.clientName, paymentMethod: "" };
  return buildInvoicePayloadFromQuickEdit([], [], [], "C-1", values, options, detail, { enforceTotalMatch })!;
}

describe("V6.2 — mixed invoice: the $0 «Control y corte de puntos» line is left out", () => {
  const rows = [row(1, "100", 50000), row(2, "504", 0)];

  it("browser: one line, Σ payments == Provet total, nothing unmapped", () => {
    const payload = drawerPayload(rows, 50000);
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0]).toMatchObject({ code: "CG", taxed_price: 50000 });
    expect(payload.payments[0].value).toBe(50000);
    expect(findUnmappedItems(queueRow(rows, 50000).items, options)).toEqual([]);
  });

  it("server binding accepts exactly what the browser built", () => {
    expect(checkPayloadLinesAgainstRows(drawerPayload(rows, 50000).items, rows, 50000, mapping.items)).toEqual({ ok: true });
  });

  it("server binding still refuses a payload that drops a priced line", () => {
    const priced = [row(1, "100", 50000), row(3, "100", 20000), row(2, "504", 0)];
    const short = drawerPayload([row(1, "100", 50000)], 50000).items;
    expect(checkPayloadLinesAgainstRows(short, priced, 70000, mapping.items)).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
  });
});

describe("V6.2 — D-5: only listed item AND exactly $0", () => {
  it("504 with a price is invoiced as any other line (unmapped ⇒ blocked by name, never dropped)", () => {
    const rows = [row(1, "100", 50000), row(2, "504", 3000)];
    expect(() => drawerPayload(rows, 53000)).toThrow(UnmappedItemError);
    expect(findUnmappedItems(queueRow(rows, 53000).items, options).map((u) => u.code)).toEqual(["504"]);
    expect(checkPayloadLinesAgainstRows([], rows, 53000, mapping.items)).toMatchObject({ ok: false, code: "unmapped_item" });
  });

  it("another item at $0 is still a gift line (H-18), not omitted", () => {
    const rows = [row(1, "100", 50000), row(4, "100", 0)];
    const payload = drawerPayload(rows, 50000);
    expect(payload.items).toHaveLength(2);
    expect(checkPayloadLinesAgainstRows(payload.items, rows, 50000, mapping.items)).toEqual({ ok: true });
  });
});

describe("V6.2 — every line is a $0 non-billable item: nothing to invoice, never the fallback line", () => {
  const rows = [row(2, "504", 0)];

  it("browser refuses by name, even with the total check bypassed and a non-zero header", () => {
    expect(() => drawerPayload(rows, 0)).toThrow(OnlyNonBillableItemsError);
    expect(() => drawerPayload(rows, 40000, false)).toThrow(OnlyNonBillableItemsError);
  });

  it("server binding refuses it instead of expecting the fallback line", () => {
    const fallback = drawerPayload([], 40000, false).items;
    expect(checkPayloadLinesAgainstRows(fallback, rows, 40000, mapping.items)).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
    expect(checkPayloadLinesAgainstRows([], rows, 0, mapping.items)).toMatchObject({ ok: false, code: "item_taxes_mismatch" });
  });

  it("the queue row goes to «Sin cobro» even when the header is not 0 (defence, 0 cases measured)", () => {
    const zeroHeader = queueRow(rows, 0);
    const oddHeader = queueRow(rows, 40000);
    expect(isZeroTotalClosed(zeroHeader)).toBe(true);
    expect(isZeroTotalClosed(oddHeader as ConsultationQueueRow)).toBe(true);
    expect(isZeroTotalClosed(queueRow([row(2, "504", 0), row(1, "100", 40000)], 40000))).toBe(false);
    expect(isZeroTotalClosed({ ...oddHeader, hasCreditNote: true })).toBe(false);
    expect(isZeroTotalClosed({ ...oddHeader, total: -5000 })).toBe(false); // a negative header is never hidden
  });

  it("the eye names the Provet header when it is not 0", () => {
    expect(queueReasonView(queueRow(rows, 0))).toMatchObject({ title: "Sin cobro · total $ 0", lines: ["No hay nada que facturar."] });
    expect(queueReasonView(queueRow(rows, 40000))).toMatchObject({
      title: "Sin cobro",
      lines: ["Solo trae ítems que no se facturan (Control y corte de puntos).", "La cabecera de Provet dice $ 40000.00: revise la factura en Provet."],
    });
  });
});

describe("V6.2 — withoutOmittableLines", () => {
  it("keeps order and every non-omittable line; absent or non-finite amounts stay", () => {
    const lines = [
      { code: "504", sum_total: 0 }, { code: "100", sum_total: 0 }, { code: "504", sum_total: 1 },
      { code: "504", sum_total: Infinity }, { code: "504" }, { code: "504", sum_total: -0 },
    ];
    expect(withoutOmittableLines(lines)).toEqual([lines[1], lines[2], lines[3], lines[4]]);
    expect(withoutOmittableLines([])).toEqual([]);
  });
});
