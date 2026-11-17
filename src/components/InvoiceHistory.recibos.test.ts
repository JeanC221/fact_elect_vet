import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InvoiceHistory } from "@/components/InvoiceHistory";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

const NOW = new Date("2026-11-17T16:00:00Z");
function entry(id: string, extra: Partial<InvoiceHistoryEntry> = {}): InvoiceHistoryEntry {
  return { invoiceId: id, cufe: "C", status: "Accepted", consultationId: `c-${id}`, paymentMethod: "Efectivo", emittedAt: new Date("2026-11-17T15:42:00Z"), patientName: "Luna", documentKind: "invoice", invoiceNumber: `FE-1-${id}`, paymentMode: "credito", formSnapshot: { name: "Carlos Gómez Ficticio", identificationNumber: "72345118", paidAmount: 142500 }, ...extra } as unknown as InvoiceHistoryEntry;
}
const PAGE = { page: 1, pageSize: 15 as const, search: "", sort: null, onPageChange: () => {}, onPageSizeChange: () => {}, onStatusChange: () => {}, onSearchChange: () => {}, onSort: () => {}, now: NOW };
const html = (entries: InvoiceHistoryEntry[], extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(InvoiceHistory, { ...PAGE, status: "All", entries, rows: [], total: entries.length, ...extra } as never));

describe("Historial: filtro «Recibos por hacer» (Plan O · O9, R-03/R-04)", () => {
  it("con pendientes, el segmento trae la cuenta; con 0 y sin seleccionar no existe", () => {
    expect(html([entry("2190")], { receipts: { count: 3, total: 537500 } })).toContain("Recibos por hacer (3)");
    expect(html([entry("2190")], { receipts: { count: 0, total: 0 } })).not.toContain("Recibos por hacer");
    expect(html([entry("2190")])).not.toContain("Recibos por hacer");
  });

  it("seleccionado con 0 se queda visible (R-04) y dice que no hay recibos", () => {
    const m = html([], { status: "Receipts", receipts: { count: 0, total: 0 } });
    expect(m).toContain("Recibos por hacer (0)");
    expect(m).toContain("No hay recibos por hacer");
    expect(m).toContain("Todas las facturas a crédito ya tienen su recibo de abono.");
    expect(m).not.toContain("Ningún documento coincide");
  });

  it("tabla propia: factura, cliente, abonar, forma real, emitida, y los dos botones por fila; suma arriba", () => {
    const rows = [entry("2190"), entry("2188", { paymentMethod: "Tarjeta débito", formSnapshot: { name: "María Pérez Prueba", identificationNumber: "1045678901", paidAmount: 85000 } as never })];
    const m = html(rows, { status: "Receipts", receipts: { count: 2, total: 227500 }, onConfirmReceipt: async () => true });
    for (const h of ["Factura", "Cliente", "Paciente", "Abonar", "Forma real del pago", "Emitida"]) expect(m).toContain(h);
    expect(m).toContain("FE-1-2190");
    expect(m).toContain("$142.500");
    expect(m).toContain("Tarjeta débito");
    expect(m).toContain("17/11/26 10:42");
    expect(m).toContain("$227.500 por abonar en 2 facturas.");
    expect((m.match(/Abrir Siigo Nube ↗/g) ?? []).length).toBe(2);
    expect((m.match(/<button[^>]*>[^<]*Recibo hecho/g) ?? []).length).toBe(2);
    expect(m).not.toContain("Estado en la DIAN</th>");
  });

  it("sin forma de pago en la fila se muestra «—», no se inventa", () => {
    const m = html([entry("2190", { paymentMethod: "" })], { status: "Receipts", receipts: { count: 1, total: 142500 } });
    expect(m).toContain("—");
    expect(m).not.toContain("pago en Provet");
  });

  it("«Pendiente» (relleno cuando Provet no trajo forma de pago) no se muestra como forma de pago, ni en la tabla ni en el aviso de la fila", () => {
    const table = html([entry("2190", { paymentMethod: "" })], { status: "Receipts", receipts: { count: 1, total: 142500 } });
    expect(table).not.toContain(">Pendiente<");
    const notice = html([entry("2190", { paymentMethod: "" })]);
    expect(notice).toContain("Recibo de abono pendiente · FE-1-2190 · $142.500</div>");
    expect(notice).not.toContain("en pendiente");
  });

  it("sin acción de confirmar (celular, solo lectura) no hay «Recibo hecho»; el atajo a Siigo Nube sí", () => {
    const m = html([entry("2190")], { status: "Receipts", receipts: { count: 1, total: 142500 } });
    expect(m).not.toMatch(/<button[^>]*>[^<]*Recibo hecho/);
    expect(m).toContain("Abrir Siigo Nube ↗");
  });

  it("una fila con el recibo ya marcado sale de la tabla sin esperar al servidor", () => {
    const m = html([entry("2190", { receiptConfirmedAt: new Date("2026-11-17T16:00:00Z") })], { status: "Receipts", receipts: { count: 1, total: 142500 }, onConfirmReceipt: async () => true });
    expect(m).not.toContain("FE-1-2190");
    expect(m).toContain("No hay recibos por hacer");
  });

  it("control: fuera del filtro la tabla es la de siempre", () => {
    const m = html([entry("2190")], { receipts: { count: 1, total: 142500 } });
    expect(m).toContain("Estado en la DIAN");
    expect(m).not.toContain("Forma real del pago");
  });
});
