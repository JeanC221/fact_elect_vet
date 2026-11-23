import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueTable, isListRow } from "@/components/QueueTable";
import { DEFAULT_QUEUE_SORT } from "@/components/ConsultationQueue";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/** Plan V · V5.2 (mockup 24, V-05): las vistas de «Otras» → sin Finalizada, sin Estado, sin botones; solo el ojo. */
const mk = (id: string, state: string, extra: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow => ({
  id, clientId: "c", clientName: `Cliente ${id}`, clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "",
  items: [], patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: { state, reason: null, message: null }, ...extra,
} as never);
const noop = () => undefined;
const base = { sort: DEFAULT_QUEUE_SORT, onSort: noop, showPayment: true, pairNotes: new Map(), unmappedByRow: new Map(), isAdmin: false, onReview: noop, onView: noop };
const html = (rows: ConsultationQueueRow[], compact: boolean) => renderToStaticMarkup(createElement(QueueTable, { ...base, rows, compact }));

const LISTA = mk("11260000001", "PENDIENTE");
const DESCARTADA = mk("11260000002", "DESCARTADA");
const BORRADOR = mk("borrador-17219", "PENDIENTE", { provetStatus: "pending" });
const FUERA = mk("11260000003", "FUERA_DE_CORTE");

describe("QueueTable — vistas de «Otras» (compact)", () => {
  it("sin columnas Finalizada ni Estado", () => {
    const m = html([DESCARTADA, BORRADOR, FUERA], true);
    expect(m).not.toContain("Finalizada");
    expect(m).not.toContain("Estado");
  });
  it("sin botones de acción: solo el ojo", () => {
    const m = html([DESCARTADA, BORRADOR, FUERA], true);
    expect(m).not.toContain("Facturar");
    expect(m).not.toContain("Ya está en Siigo");
    expect((m.match(/aria-label="Ver /g) ?? []).length).toBe(3);
  });
  it("conserva N.º Provet, Cliente, Total y Creada", () => {
    const m = html([DESCARTADA], true);
    for (const h of ["N.º Provet", "Cliente", "Total", "Creada"]) expect(m).toContain(h);
  });
});

describe("QueueTable — «Listas» y «Todas» (no compact)", () => {
  it("«Listas»: con Finalizada, Estado y botones, sin ojo", () => {
    const m = html([LISTA], false);
    expect(m).toContain("Finalizada");
    expect(m).toContain("Estado");
    expect(m).toContain("Facturar");
    expect(m).not.toContain('aria-label="Ver ');
  });
  it("«Todas»: la fila de Otras solo lleva el ojo; la de Listas, sus botones", () => {
    const m = html([LISTA, DESCARTADA, BORRADOR], false);
    expect((m.match(/aria-label="Ver /g) ?? []).length).toBe(2);
    expect((m.match(/>Facturar</g) ?? []).length).toBe(1);
  });
});

describe("isListRow", () => {
  it("true solo para lo que está en «Listas por facturar»", () => {
    expect(isListRow(LISTA)).toBe(true);
    expect([DESCARTADA, BORRADOR, FUERA].map((r) => isListRow(r))).toEqual([false, false, false]);
  });
});
