import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditNoteQueuePanel } from "@/components/CreditNoteQueuePanel";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

/**
 * Plan NP · NP3 (`docs/PLAN_NC_SEGUN_MODO_PAGO.md` §2.2, §10 decisiones 1 y 6) — the row reads its rule from the item
 * (`invoicePaymentMode`, stamped by the server), never from the loaded history (H3). Rendering only, no jsdom.
 */
const item = (id: string, extra: Partial<CreditNoteQueueItem> = {}): CreditNoteQueueItem => ({
  provetCreditNoteId: id, consultationId: `4${id}`, documentKey: null, originKind: "consultation", state: "ready", message: "Lista para emitir.", siigoInvoiceId: `inv-${id}`, totalCents: 3_500_000,
  lines: [], suggestedReason: 1, detectedAt: "2026-11-12T10:00:00Z", businessDaysPending: 1, alert: "pending", invoicePaymentMode: "contado", ...extra,
});
const full = (id: string, mode: CreditNoteQueueItem["invoicePaymentMode"]) => item(id, { state: "full_reversal", message: "Provet revirtió la factura completa.", invoicePaymentMode: mode });
const html = (items: CreditNoteQueueItem[], context: (i: CreditNoteQueueItem) => Record<string, unknown> = () => ({})) => renderToStaticMarkup(createElement(CreditNoteQueuePanel, {
  data: { items, meta: { alertBusinessDays: 3, overdue: 0, currentPaymentMode: "credito" } }, isLoading: false, loadError: null, onRefresh: () => {}, onEmit: () => {}, context,
  onGoToInvoice: () => {}, onGoToQueue: () => {}, onMarkOutside: () => {},
}));
const buttons = (m: string, text: string) => m.match(new RegExp(`<button[^>]*>${text}</button>`, "g")) ?? [];

describe("CreditNoteQueuePanel: la fila según la forma de pago de su factura (NP3)", () => {
  it("crédito/lista: sin «Emitir nota crédito», insignia «Factura a crédito», motivo y «Ya la hice en Siigo»", () => {
    const m = html([item("7752", { invoicePaymentMode: "credito" })], () => ({ invoiceNumber: "FE-1-2190" }));
    expect(buttons(m, "Emitir nota crédito")).toHaveLength(0);
    expect(m).toContain("Factura a crédito");
    expect(m).toContain("La nota crédito se hace en Siigo Nube");
    expect(buttons(m, "Ya la hice en Siigo")).toHaveLength(1);
  });

  it("sin confirmar/lista: sin «Emitir», «Forma de pago sin confirmar» y «Ya la hice en Siigo»", () => {
    const m = html([item("7753", { invoicePaymentMode: "unknown" })]);
    expect(buttons(m, "Emitir nota crédito")).toHaveLength(0);
    expect(m).toContain("Forma de pago sin confirmar");
    expect(buttons(m, "Ya la hice en Siigo")).toHaveLength(1);
  });

  it("crédito/total: sin «Ir a la factura», nota «anúlela en Siigo Nube» y «Ya la hice en Siigo» (decisión 6)", () => {
    const m = html([full("7754", "credito")], () => ({ invoiceNumber: "FE-1-2191" }));
    expect(m).not.toContain("Ir a FE-1-2191");
    expect(m).not.toContain("Anule la factura desde el historial");
    expect(m).toContain("Factura a crédito");
    expect(m).toContain("A crédito: anúlela en Siigo Nube con el área que corresponde.");
    expect(buttons(m, "Ya la hice en Siigo")).toHaveLength(1);
  });

  it("sin confirmar/total: sin «Ir a la factura» y con «Ya la hice en Siigo»", () => {
    const m = html([full("7755", "unknown")]);
    expect(m).not.toMatch(/Ir a (la factura|FE-)/);
    expect(m).toContain("Forma de pago sin confirmar: anúlela en Siigo Nube");
    expect(buttons(m, "Ya la hice en Siigo")).toHaveLength(1);
  });

  it("contado (control): «Emitir» activo en lista, «Ir a» en total, ningún «Ya la hice en Siigo»", () => {
    const m = html([item("7740"), full("7741", "contado")], (i) => (i.provetCreditNoteId === "7741" ? { invoiceNumber: "FE-1-2178" } : {}));
    const emit = buttons(m, "Emitir nota crédito");
    expect(emit).toHaveLength(1);
    expect(emit[0]).not.toMatch(/disabled=""/);
    expect(m).toContain("Ir a FE-1-2178");
    expect(buttons(m, "Ya la hice en Siigo")).toHaveLength(0);
  });

  it("el contexto de la página ya no decide: un `creditBlock` heredado no apaga una fila de contado (H3)", () => {
    const m = html([item("7742")], () => ({ creditBlock: { label: "Factura a crédito", annul: "", annulShort: "", creditNote: "x" } }));
    expect(buttons(m, "Emitir nota crédito")).toHaveLength(1);
    expect(m).not.toContain("Factura a crédito");
  });

  it("fuera de la app (sin cambios): «Ya la hice en Siigo»; falta la factura: «Ir a la cola»", () => {
    const m = html([
      item("7760", { state: "outside_app", message: "x", siigoInvoiceId: null, invoicePaymentMode: null }),
      item("7761", { state: "needs_invoice", message: "Facture primero la consulta.", siigoInvoiceId: null, invoicePaymentMode: null }),
    ]);
    expect(buttons(m, "Ya la hice en Siigo")).toHaveLength(1);
    expect(m).toContain("Se facturó antes de usar la app.");
    expect(buttons(m, "Ir a la cola")).toHaveLength(1);
  });
});
