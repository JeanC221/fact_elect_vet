import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueTable } from "@/components/QueueTable";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/** La tabla se queda quieta al cambiar de filtro: mismos anchos de columna en todas las vistas, sin depender de las filas visibles. */
const mk = (id: string, extra: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow => ({
  id, consultationId: "k", clientId: "c", clientName: "Ana", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [],
  patientName: "Toby", total: 1000, paymentMethod: "Pendiente", provetStatus: "closed", createdAt: new Date("2026-11-20T15:00:00Z"), finalizedAt: "2026-11-20T16:00:00Z",
  totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: { state: "PENDIENTE", reason: null, message: null }, ...extra,
} as never);
const html = (rows: ConsultationQueueRow[], compact: boolean, showPayment = false) => renderToStaticMarkup(createElement(QueueTable, {
  rows, compact, sort: { column: "finalizedAt", direction: "desc" }, onSort: () => {}, showPayment, pairNotes: new Map(), isAdmin: false, onReview: () => {}, onView: () => {},
} as never));
const cols = (m: string) => [...m.matchAll(/<col class="([^"]*)"\/>/g)].map((x) => x[1]);
const width = (c: string) => c.match(/w-\[\d+px\]/)?.[0];

describe("QueueTable — columnas quietas", () => {
  const few = [mk("A1")];
  const many = [mk("B1", { consultationId: null, clientName: "Patricia Zurbaran Barriios", patientName: "Maria Lucia Gelves Alvendano" }), mk("B2", { hasCreditNote: true })];
  it("lleva un <colgroup> con un ancho fijo por columna", () => {
    const c = cols(html(few, false));
    expect(c.length).toBe(8);
    expect(c.every((x) => width(x) !== undefined)).toBe(true);
  });
  it("las columnas son las mismas con pocas filas, con muchas y en «Otras»", () => {
    const a = cols(html(few, false)), b = cols(html(many, false)), o = cols(html(many, true));
    expect(b).toEqual(a);
    // Factura, Cliente, Documento, Paciente y Total (las 5 primeras) no se mueven entre «Listas» y «Otras»; la fecha ocupa el hueco de Finalizada.
    expect(o.slice(0, 5).map(width)).toEqual(a.slice(0, 5).map(width));
    expect(width(o[5])).toBe(width(a[5]));
    expect(o.slice(6).map(width)).toEqual(a.slice(6).map(width));
  });
  it("con la columna Pago también quedan fijas y de igual ancho en las dos vistas", () => {
    const a = cols(html(few, false, true)), o = cols(html(many, true, true));
    expect(a.length).toBe(9);
    expect(o.map(width)).toEqual(a.map(width));
  });
  it("en «Otras» el ojo ocupa los dos últimos huecos (no hay Estado) y va a la derecha", () => {
    const o = html([mk("D1", { queueState: { state: "DESCARTADA", reason: null, message: null } as never })], true);
    expect(o).toContain('colSpan="2"');
    expect(o).not.toContain(">Estado");
    expect(html(few, false)).not.toContain('colSpan="2"');
  });
  it("Creada solo aparece en «Otras» (la columna Finalizada ocupa su hueco en «Listas»)", () => {
    expect(html(many, true)).toContain(">Creada");
    expect(html(many, false)).not.toContain(">Creada");
    expect(html(many, false)).toContain(">Finalizada");
  });
});
