import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditNoteQueuePanel, creditNoteAmount, creditNoteBadgeTone } from "@/components/CreditNoteQueuePanel";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import type { CreditNoteQueueResponse } from "@/mappers/creditNoteQueueView";

function item(id: string, extra: Partial<CreditNoteQueueItem> = {}): CreditNoteQueueItem {
  return {
    provetCreditNoteId: id, consultationId: `4${id}`, documentKey: null, originKind: "consultation", state: "ready", message: "Lista para emitir.", siigoInvoiceId: `inv-${id}`, totalCents: 3_500_000,
    lines: [], suggestedReason: 1, detectedAt: "2026-10-12T10:00:00Z", businessDaysPending: 1, alert: "pending", ...extra,
  };
}
function data(items: CreditNoteQueueItem[]): CreditNoteQueueResponse {
  return { items, meta: { alertBusinessDays: 3, overdue: items.filter((i) => i.alert === "overdue").length } };
}
const NOOP = { onRefresh: () => {}, onEmit: () => {} };
function html(props: Record<string, unknown>): string {
  return renderToStaticMarkup(createElement(CreditNoteQueuePanel, { data: null, isLoading: false, loadError: null, ...NOOP, ...props }));
}

describe("CreditNoteQueuePanel (H-11, H-12)", () => {
  it("lista como tabla con las columnas de la cola y el valor con signo", () => {
    const m = html({ data: data([item("7731")]), context: () => ({ client: "Carlos Gómez Ficticio", patient: "Luna", invoiceNumber: "FE-1-2160" }) });
    for (const h of ["Devolución en Provet", "Factura original", "Cliente · paciente", "Valor", "Plazo", "Estado"]) expect(m).toContain(h);
    expect(m).toContain("Devolución #7731");
    expect(m).toContain("− $ 35.000");
    expect(m).toContain("Carlos Gómez Ficticio · Luna");
    expect(m).toContain("#47731");
    expect(m).toContain("FE-1-2160");
    expect(m).toContain("1 por emitir");
    expect(m).toContain("Emitir nota crédito");
  });

  it("V8.6 · venta de mostrador: número de factura y «Venta de mostrador», sin «consulta #» ni «null»", () => {
    const sale = item("8801", { consultationId: null, documentKey: "11260004513", originKind: "counter_sale" });
    const m = html({ data: data([sale]), context: () => ({ client: "Carlos Mejía Soto", patient: undefined }) });
    expect(m).toContain("11260004513");
    expect(m).toContain("Venta de mostrador");
    expect(m).not.toMatch(/consulta #|null|undefined/i);
  });

  it("V8.6 · consulta con factura: el número y debajo «Consulta»", () => {
    const m = html({ data: data([item("8802", { documentKey: "11260004512", originKind: "consultation" })]) });
    expect(m).toContain("11260004512");
    expect(m).toMatch(/Consulta/);
    expect(m).not.toContain("#48802");
  });

  it("vencida: cuenta en el encabezado y la insignia del plazo es roja con ícono", () => {
    const m = html({ data: data([item("1", { alert: "overdue", businessDaysPending: 7 }), item("2")]) });
    expect(m).toContain("2 por emitir");
    expect(m).toContain("1 vencida");
    expect(m).toContain("text-status-rejected-text");
  });

  it("devolución total: insignia info, sin «Emitir», con enlace a la factura", () => {
    const full = item("3", { state: "full_reversal", message: "Provet revirtió la factura completa." });
    const m = html({ data: data([full]), context: () => ({ invoiceNumber: "FE-1-2178" }), onGoToInvoice: () => {} });
    expect(creditNoteBadgeTone(full)).toBe("info");
    expect(m).toContain("Ir a FE-1-2178");
    expect(m).not.toContain("Emitir nota crédito");
    expect(m).toContain("Provet revirtió la factura completa.");
  });

  it("sin factura: lleva a la cola", () => {
    const m = html({ data: data([item("4", { state: "needs_invoice", message: "Emita primero la factura." })]), onGoToQueue: () => {} });
    expect(m).toContain("Ir a la cola");
  });

  it("NC3 · anterior al inicio: «Hacer en Siigo Nube», tono neutro, mensaje y ningún botón", () => {
    const msg = "La factura de la consulta #47741 es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí.";
    const out = item("7741", { state: "outside_app", message: msg, siigoInvoiceId: null, alert: "overdue", businessDaysPending: 5 });
    const m = html({ data: data([out]), onGoToQueue: () => {}, onGoToInvoice: () => {} });
    expect(creditNoteBadgeTone(out)).toBe("neutral");
    expect(m).toContain("Hacer en Siigo Nube");
    expect(m).toContain(msg);
    expect(m).toContain("1 vencida");
    expect(m).not.toContain("Falta la factura");
    expect(m).not.toContain("Ir a la cola");
    expect(m).not.toContain("Ir a la factura");
    expect(m).not.toContain("Emitir nota crédito");
    expect(m.slice(m.indexOf("<tbody"))).not.toContain("<button");
  });

  it("sin cliente conocido muestra «—», no un hueco", () => {
    expect(html({ data: data([item("5")]) })).toContain("text-muted\">—</span>");
  });

  it("vacío dentro del mismo panel, con título y texto", () => {
    const m = html({ data: data([]) });
    expect(m).toContain("Notas crédito pendientes");
    expect(m).toContain("No hay devoluciones por emitir");
    expect(m).toContain("Cuando alguien registre una devolución en Provet, aparecerá aquí.");
    expect(m).not.toContain("<table");
  });

  it("error: título, qué hacer, Reintentar y el texto del servidor plegado; nunca «vacío»", () => {
    const m = html({ loadError: "Error de red al consultar las notas crédito pendientes." });
    expect(m).toContain('role="alert"');
    expect(m).toContain("No se pudo consultar Provet");
    expect(m).toContain("No se perdió nada.");
    expect(m).toContain("Reintentar");
    expect(m).toContain("<details");
    expect(m).toContain("Error de red al consultar");
    expect(m).not.toContain("No hay devoluciones por emitir");
    expect(m).not.toContain("falsa tranquilidad");
  });

  it("carga inicial: esqueleto de tabla, sin vacío ni error", () => {
    const m = html({ isLoading: true });
    expect(m).toContain("Consultando notas crédito…");
    expect(m).toContain("animate-pulse");
    expect(m).not.toContain("No hay devoluciones por emitir");
  });

  it("creditNoteAmount", () => {
    expect(creditNoteAmount(null)).toBeNull();
    expect(creditNoteAmount(1_850_000)).toBe("− $ 18.500");
  });

  it("aviso: usa el umbral real de días hábiles", () => {
    expect(html({ data: data([item("6")]) })).toContain("antes de 3 días hábiles");
  });
});
