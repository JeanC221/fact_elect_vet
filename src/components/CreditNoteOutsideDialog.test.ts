import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditNoteOutsideDialog } from "@/components/CreditNoteOutsideDialog";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

const item: CreditNoteQueueItem = {
  provetCreditNoteId: "29394", creditNoteNumber: "11240001234", consultationId: "17150", documentKey: "11260011579", originKind: "consultation", state: "outside_app", message: "x", siigoInvoiceId: null,
  totalCents: 7_280_000, lines: [], suggestedReason: null, detectedAt: "2026-11-16T15:00:00Z", businessDaysPending: 4, alert: "overdue", invoicePaymentMode: null,
};
const html = (over: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(CreditNoteOutsideDialog, { item, siigoNumber: "", onSiigoNumberChange: () => {}, busy: false, error: null, onConfirm: () => {}, onCancel: () => {}, ...over }));

describe("CreditNoteOutsideDialog", () => {
  it("cerrado sin fila; abierto: acción exacta, devolución, valor, aviso de que es local y campo opcional", () => {
    expect(html({ item: null })).toBe("");
    const m = html({ clientPatient: "MARIA JOSE SILVERA HERNANDEZ · KIARA" });
    expect(m).toContain("Marcar como hecha en Siigo");
    expect(m).toContain("Devolución 11240001234 · − $ 72.800");
    expect(m).toContain("MARIA JOSE SILVERA HERNANDEZ · KIARA");
    expect(m).toContain("La app no puede comprobar que la nota crédito exista en Siigo");
    expect(m).toContain("(opcional)");
    expect(m).toContain('maxLength="40"');
    expect(m).toContain("Marcar como hecha</button>");
  });
  it("el error del servidor se ve en el diálogo y mientras guarda no se puede reenviar", () => {
    expect(html({ error: "No se pudo marcar: la base de datos no respondió." })).toContain("No se pudo marcar: la base de datos no respondió.");
    const busy = html({ busy: true });
    expect(busy).toContain("Guardando…");
    expect(busy).toMatch(/<input[^>]*disabled/);
  });
  it("NP5 — antes de usar la app: sin pista del número (como hoy)", () => {
    expect(html()).not.toContain("Anótelo si lo tiene");
  });
  it("NP5 — factura a crédito: el motivo, el número pedido de forma destacada y nada del recibo", () => {
    const m = html({ item: { ...item, state: "ready", siigoInvoiceId: "inv-1", invoicePaymentMode: "credito" } });
    expect(m).toContain("La factura se emitió a crédito: confirme que la nota crédito de esta devolución ya está hecha en Siigo Nube.");
    expect(m).toContain("Anótelo si lo tiene");
    expect(m).toContain("(opcional)");
    expect(m).not.toMatch(/recibo|abono/i);
  });
  it("NP5 — forma de pago sin confirmar: su propio motivo", () => {
    const m = html({ item: { ...item, state: "full_reversal", siigoInvoiceId: "inv-1", invoicePaymentMode: "unknown" } });
    expect(m).toContain("No se pudo confirmar cómo se emitió esta factura: confirme que la nota crédito de esta devolución ya está hecha en Siigo Nube.");
    expect(m).not.toMatch(/recibo|abono/i);
  });
});
