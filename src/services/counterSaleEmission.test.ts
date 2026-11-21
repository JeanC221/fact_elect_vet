import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/provetInvoiceDetail", () => ({ fetchInvoicesByIdOneByOne: vi.fn() }));
vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return { ...actual, fetchCreditNotes: vi.fn(), fetchInvoiceRowsForInvoices: vi.fn() };
});

import { fetchInvoicesByIdOneByOne } from "@/services/provetInvoiceDetail";
import { fetchCreditNotes, fetchInvoiceRowsForInvoices, ProvetApiError } from "@/services/provetApi";
import { CounterSaleEmissionError, readCounterSaleAmounts, readCounterSaleInvoice } from "@/services/counterSaleEmission";
import { EmissionDocumentMismatchError } from "@/mappers/emissionDocument";
import { parseDocumentKey } from "@/mappers/documentKey";
import { provetInvoiceRawSchema, type ProvetInvoiceRaw } from "@/schemas/provetApi";

/**
 * Plan V · V1.5 (D-3) — the Provet side of emitting a counter sale: read by its invoice id (it has no
 * consultation), proven to be that sale, Finalized, without a Provet credit note (V8.5, by invoice), with its
 * own rows and its VAT-inclusive total. Every refusal happens before the claim and before Siigo.
 */
const KEY = parseDocumentKey("11260000991");
const TOKEN = "provet-tok";

function invoice(over: Record<string, unknown> = {}): ProvetInvoiceRaw {
  return provetInvoiceRawSchema.parse({
    id: "18", url: "https://provet.test/invoice/18/", status: "3", total: 50000, total_vat: 0, total_with_vat: 59500,
    consultation: null, credit_note: false, countersale: true, original_consultation: null, client: "https://provet.test/client/7/",
    invoice_number: "11260000991", invoice_date: "2026-11-20T10:00:00-05:00", ...over,
  });
}
const creditNote = (id: string, original: string, over: Record<string, unknown> = {}) =>
  invoice({ id, url: `https://provet.test/invoice/${id}/`, credit_note: true, countersale: true, total_with_vat: -59500,
    invoice_number: `1126000${id.padStart(4, "0")}`, credit_note_original_invoice: `https://provet.test/invoice/${original}/`, ...over });
const row = (invoiceId: string, sumTotal: number) => ({
  url: `https://provet.test/invoicerow/${invoiceId}${sumTotal}/`, invoice: `https://provet.test/invoice/${invoiceId}/`, item: "100",
  name: "Concentrado", quantity: 1, price: 0, price_with_vat: 0, vat_percentage: 0, sum_total: sumTotal, sum: 0, sum_vat: 0, credited_invoicerow: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([invoice()]);
  vi.mocked(fetchCreditNotes).mockResolvedValue([]);
  vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([row("18", 50000), row("18", 9500)] as never);
});

const caught = async (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe("readCounterSaleInvoice (V1.5, D-3)", () => {
  it("reads GET /invoice/{id}/ once and returns the sale when it is the one the request names", async () => {
    const sale = await readCounterSaleInvoice({ documentKey: KEY, invoiceId: "18" }, TOKEN);
    expect(sale.invoice_number).toBe("11260000991");
    expect(fetchInvoicesByIdOneByOne).toHaveBeenCalledTimes(1);
    expect(fetchInvoicesByIdOneByOne).toHaveBeenCalledWith(["18"], TOKEN, undefined);
  });

  it("a non-numeric invoice id → mismatch before any Provet read", async () => {
    expect(await caught(readCounterSaleInvoice({ documentKey: KEY, invoiceId: "18/../1" }, TOKEN))).toBeInstanceOf(EmissionDocumentMismatchError);
    expect(fetchInvoicesByIdOneByOne).not.toHaveBeenCalled();
  });

  it("a 404 (the sale is gone) → mismatch, reload: never a guessed document", async () => {
    vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([]);
    const err = await caught(readCounterSaleInvoice({ documentKey: KEY, invoiceId: "18" }, TOKEN));
    expect(err).toBeInstanceOf(EmissionDocumentMismatchError);
    expect((err as Error).message).toContain("venta de mostrador");
  });

  it.each([
    ["a consultation's invoice sent as a sale", { countersale: false, consultation: "https://provet.test/consultation/9911/" }],
    ["another number", { invoice_number: "11260000992" }],
  ])("%s → mismatch (409), no further read", async (_l, over) => {
    vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([invoice(over)]);
    expect(await caught(readCounterSaleInvoice({ documentKey: KEY, invoiceId: "18" }, TOKEN))).toBeInstanceOf(EmissionDocumentMismatchError);
    expect(fetchCreditNotes).not.toHaveBeenCalled();
  });

  it("a sale that is not Finalized → refused by name (provet_invoice_not_finalized), in sale words", async () => {
    vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([invoice({ status: "0" })]);
    const err = await caught(readCounterSaleInvoice({ documentKey: KEY, invoiceId: "18" }, TOKEN));
    expect(err).toBeInstanceOf(CounterSaleEmissionError);
    expect((err as CounterSaleEmissionError).code).toBe("provet_invoice_not_finalized");
    expect((err as Error).message).toContain("venta de mostrador 11260000991");
    expect((err as Error).message).not.toContain("consulta");
  });

  it("a Provet read failure propagates (fail loud, the route answers it as today)", async () => {
    vi.mocked(fetchInvoicesByIdOneByOne).mockRejectedValue(new ProvetApiError("http_error", "boom"));
    expect(await caught(readCounterSaleInvoice({ documentKey: KEY, invoiceId: "18" }, TOKEN))).toBeInstanceOf(ProvetApiError);
  });
});

describe("readCounterSaleAmounts (V1.5 + V8.5)", () => {
  it("returns the VAT-inclusive total and only this sale's rows, sum_total verbatim (none dropped)", async () => {
    vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([row("18", 59500), row("18", 0), row("18", -100), row("99", 1)] as never);
    const { provetTotal, rows } = await readCounterSaleAmounts(invoice(), TOKEN);
    expect(provetTotal).toBe(59500);
    expect(rows.map((r) => r.sum_total)).toEqual([59500, 0, -100]);
    expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith(["18"], TOKEN, undefined);
  });

  it("an NC of the sale in Provet (linked by credit_note_original_invoice) → refused, nothing emitted", async () => {
    vi.mocked(fetchCreditNotes).mockResolvedValue([creditNote("25", "18")]);
    const err = await caught(readCounterSaleAmounts(invoice(), TOKEN));
    expect(err).toBeInstanceOf(CounterSaleEmissionError);
    expect((err as CounterSaleEmissionError).code).toBe("counter_sale_has_credit_note");
    expect((err as Error).message).toContain("11260000991");
    expect((err as Error).message).toContain("#25");
  });

  it("a partial NC (positive sum on its row, H-17a 22379) still blocks: the link decides, never the sign", async () => {
    vi.mocked(fetchCreditNotes).mockResolvedValue([creditNote("26", "18", { total_with_vat: 100 })]);
    expect(((await caught(readCounterSaleAmounts(invoice(), TOKEN))) as CounterSaleEmissionError).code).toBe("counter_sale_has_credit_note");
  });

  it("an NC of another invoice does not block", async () => {
    vi.mocked(fetchCreditNotes).mockResolvedValue([creditNote("25", "77")]);
    expect((await readCounterSaleAmounts(invoice(), TOKEN)).provetTotal).toBe(59500);
  });

  it("an NC reverted by another NC (NC de NC) still blocks and says it is handled by hand (Q7)", async () => {
    vi.mocked(fetchCreditNotes).mockResolvedValue([creditNote("25", "18"), creditNote("30", "25", { total_with_vat: 59500 })]);
    const err = await caught(readCounterSaleAmounts(invoice(), TOKEN));
    expect((err as Error).message).toContain("#30");
    expect((err as Error).message).toMatch(/a mano/);
  });

  it("no total_with_vat → refused by name (provet_total_missing), never 0", async () => {
    const err = await caught(readCounterSaleAmounts(invoice({ total_with_vat: null }), TOKEN));
    expect((err as CounterSaleEmissionError).code).toBe("provet_total_missing");
    expect((err as Error).message).toContain("venta de mostrador 11260000991");
  });

  it("a failed credit-note read fails the emission (never read as «no NC»)", async () => {
    vi.mocked(fetchCreditNotes).mockRejectedValue(new ProvetApiError("http_error", "boom"));
    expect(await caught(readCounterSaleAmounts(invoice(), TOKEN))).toBeInstanceOf(ProvetApiError);
  });
});
