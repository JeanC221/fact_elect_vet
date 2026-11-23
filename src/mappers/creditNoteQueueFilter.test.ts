import { describe, expect, it } from "vitest";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { EMPTY_FILTERS, filterCreditNotes, filterCounts, paymentColumn, rowStateFacets, type CreditNoteFilters } from "@/mappers/creditNoteQueueFilter";

const item = (id: string, extra: Partial<CreditNoteQueueItem> = {}): CreditNoteQueueItem => ({
  provetCreditNoteId: id, consultationId: `4${id}`, documentKey: null, originKind: "consultation", state: "ready", message: "", siigoInvoiceId: `inv-${id}`, totalCents: 1_000_000,
  lines: [], suggestedReason: 1, detectedAt: null, businessDaysPending: 1, alert: "pending", invoicePaymentMode: "contado", ...extra,
});
const ROWS = [
  item("1"),                                                             // contado, lista
  item("2", { invoicePaymentMode: "credito" }),                          // crédito, lista ⇒ a hacer en Siigo
  item("3", { invoicePaymentMode: "unknown" }),                          // sin confirmar ⇒ por revisar
  item("4", { state: "needs_invoice", siigoInvoiceId: null, invoicePaymentMode: null }),
  item("5", { state: "outside_app", invoicePaymentMode: null }),
  item("6", { alert: "overdue" }),                                       // contado, vencida
];
const f = (states: string[] = [], pays: string[] = []): CreditNoteFilters => ({ states: new Set(states) as CreditNoteFilters["states"], pays: new Set(pays) as CreditNoteFilters["pays"] });
const ids = (rows: readonly CreditNoteQueueItem[]) => rows.map((r) => r.provetCreditNoteId);

describe("columna «Pago»", () => {
  it("contado / crédito / sin confirmar; «—» (null) donde el modo no aplica", () => {
    expect(paymentColumn(ROWS[0])).toEqual({ label: "Contado", tone: "neutral" });
    expect(paymentColumn(ROWS[1])).toEqual({ label: "Crédito", tone: "warn" });
    expect(paymentColumn(ROWS[2])).toEqual({ label: "Sin confirmar", tone: "warn" });
    expect(paymentColumn(ROWS[3])).toBeNull();
    expect(paymentColumn(ROWS[4])).toBeNull();
  });
});

describe("estados de una fila (los mismos criterios de los chips)", () => {
  it("lista de contado ⇒ ready; a crédito ⇒ outside_app; sin confirmar ⇒ review; vencida suma overdue", () => {
    expect([...rowStateFacets(ROWS[0])]).toEqual(["ready"]);
    expect([...rowStateFacets(ROWS[1])]).toEqual(["outside_app"]);
    expect([...rowStateFacets(ROWS[2])]).toEqual(["review"]);
    expect([...rowStateFacets(ROWS[3])]).toEqual(["needs_invoice"]);
    expect([...rowStateFacets(ROWS[4])]).toEqual(["outside_app"]);
    expect([...rowStateFacets(ROWS[5])].sort()).toEqual(["overdue", "ready"]);
  });
});

describe("filtrar", () => {
  it("sin filtros devuelve todas, en el mismo orden", () => expect(ids(filterCreditNotes(ROWS, EMPTY_FILTERS))).toEqual(["1", "2", "3", "4", "5", "6"]));
  it("dentro de un grupo es «o»", () => {
    expect(ids(filterCreditNotes(ROWS, f(["needs_invoice", "review"])))).toEqual(["3", "4"]);
    expect(ids(filterCreditNotes(ROWS, f([], ["credito", "unknown"])))).toEqual(["2", "3"]);
  });
  it("entre grupos es «y»", () => expect(ids(filterCreditNotes(ROWS, f(["ready"], ["contado"])))).toEqual(["1", "6"]));
  it("Pago ignora las filas sin modo (null): nunca las trata como contado", () => expect(ids(filterCreditNotes(ROWS, f([], ["contado"])))).toEqual(["1", "6"]));
  it("sin coincidencias ⇒ lista vacía", () => expect(filterCreditNotes(ROWS, f(["needs_invoice"], ["credito"]))).toEqual([]));
});

describe("conteos de cada opción (sobre todas las filas)", () => {
  it("cuenta por estado y por pago", () => {
    const c = filterCounts(ROWS);
    expect(c.states).toEqual({ overdue: 1, ready: 2, needs_invoice: 1, outside_app: 2, review: 1 });
    expect(c.pays).toEqual({ contado: 2, credito: 1, unknown: 1 });
  });
});
