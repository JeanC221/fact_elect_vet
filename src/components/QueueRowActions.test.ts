import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsultationQueue } from "@/components/ConsultationQueue";
import { QueueRowActions, DirectConfirmStrip, confirmLabel, directAnnouncement, type QueueDirect } from "@/components/QueueRowActions";
import { IDLE, type DirectConfirmState } from "@/mappers/directConfirmState";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import type { EmitReadiness, EmitSummary } from "@/mappers/quickEmitReadiness";

const queued = (id: string, extra: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow => ({
  id, clientId: "c", clientName: `Cliente ${id}`, clientDoc: "1", identificationType: "CC", identificationNumber: "1",
  email: "", phone: "", items: [], patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed",
  createdAt: new Date("2026-10-05T12:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false,
  queueState: { state: "PENDIENTE", reason: null, message: null }, ...extra,
});
const SUMMARY: EmitSummary = { total: 62000, clientName: "Ana Ruiz", identificationType: "CC", identificationNumber: "52111222", email: "ana@correo.com", phone: "3001234567", paymentLabel: "Crédito", mode: "production" };
const reading = (over: Partial<EmitReadiness> = {}): EmitReadiness => ({
  kind: "ready", unmappedCount: 0, blockers: [], reasons: [], noteReasons: [], note: null, summary: SUMMARY, signature: "s", detail: {} as never, values: {} as never, ...over,
});
const BLOCKED = reading({ kind: "blocked", reasons: ["Correo del cliente vacío o inválido", "Teléfono incompleto"], noteReasons: ["Correo del cliente vacío o inválido", "Teléfono incompleto"], note: "Correo del cliente vacío o inválido +1", focus: { target: "email" } });
const noop = () => undefined;
const direct = (over: Partial<QueueDirect> = {}): QueueDirect => ({ paymentMode: "credito", readings: new Map(), state: IDLE, retryAttempt: 0, onFacturar: noop, onConfirm: noop, onCancel: noop, ...over });
const cell = (row: ConsultationQueueRow, d?: QueueDirect, disableActions = false): string =>
  renderToStaticMarkup(createElement(QueueRowActions, { row, disableActions, onReview: noop, direct: d }));
const withReading = (r: EmitReadiness, state: DirectConfirmState = IDLE, retryAttempt = 0) => direct({ readings: new Map([["a", r]]), state, retryAttempt });
const labels = (m: string): string[] => [...m.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((x) => x[1].replace(/<[^>]*>/g, ""));

/** Captured BEFORE the change: the action cell of ConsultationQueue as it is today (plan D, §8 D5). */
const TODAY_CELLS = {
 "cells": [
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\">Facturar</button></td>",
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\" title=\"Otro puesto la tiene abierta. Puede facturar, pero confirme que no la esté editando otra persona.\">Facturar</button></td>",
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\" disabled=\"\" title=\"No se pudo comprobar el estado de esta consulta. No se puede facturar hasta confirmar con el servidor que nadie la facturó.\">Facturar</button></td>",
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\" disabled=\"\" title=\"Emitiéndose\">Facturar</button></td>",
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\" disabled=\"\" title=\"Esta consulta fue facturada y luego revertida por completo (nota crédito por el mismo importe). No hay nada que facturar.\">Facturar</button></td>",
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\" title=\"Esta consulta tiene una nota crédito real de Provet asociada. Revise y confirme el neto en el panel antes de emitir.\">Facturar</button></td>",
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\" title=\"Los totales de Provet no cuadran para esta consulta. Revise las líneas y confirme el neto en el panel antes de emitir.\">Facturar</button></td>"
 ],
 "dis": [
  "<td class=\"px-3 py-2.5 align-middle pr-4 text-center\"><button type=\"button\" class=\"inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active h-7 px-2.5 text-xs max-lg:h-9\" disabled=\"\">Facturar</button></td>"
 ]
};;

function queueCells(rows: ConsultationQueueRow[], props: Record<string, unknown> = {}): string[] {
  const m = renderToStaticMarkup(createElement(ConsultationQueue, { rows, ...props }));
  return m.split("<tr ").slice(2).map((c) => { const i = c.lastIndexOf("<td"); return c.slice(i, c.indexOf("</td>", i) + 5); });
}
const TODAY_ROWS = (): ConsultationQueueRow[] => [
  queued("ok"), queued("edit", { queueState: { state: "EN_EDICION", reason: null, message: "x" } }), queued("nostate", { queueState: undefined }),
  queued("proc", { queueState: { state: "EN_PROCESO", reason: null, message: "Emitiéndose" } }), queued("rev", { fullyReversed: true }),
  queued("cn", { hasCreditNote: true }), queued("mm", { totalMismatch: { header: 1, rows: 2 } as never }),
];

describe("QueueRowActions — marcado de hoy cuando el directo está apagado", () => {
  it("sin `direct` la celda de acción es, carácter por carácter, la de antes del Plan D", () => {
    // UX6 · C-14: la única diferencia deliberada: un botón deshabilitado con motivo lo muestra bajo el botón (no solo en `title`).
    const why = (c: string) => c.replace("<button", '<span class="inline-flex flex-col items-end gap-1"><button').replace(/ title="([^"]*)">Facturar<\/button><\/td>$/, (_m, t: string) => ` title="${t}">Facturar</button><span class="max-w-[16rem] text-right text-xs text-muted">${t}</span></span></td>`);
    const expected = TODAY_CELLS.cells.map((c) => (c.includes('disabled=""') ? why(c) : c));
    expect(expected.filter((c, i) => c !== TODAY_CELLS.cells[i])).toHaveLength(3);
    expect(queueCells(TODAY_ROWS(), { disableActions: false })).toEqual(expected);
    expect(queueCells([queued("ok")], { disableActions: true })).toEqual(TODAY_CELLS.dis);
  });
});

describe("QueueRowActions — fila lista", () => {
  const m = cell(queued("a"), withReading(reading()));
  it("[Facturar] (primario) y luego [Revisar y facturar] (secundario neutro, mockup 26-A), en ese orden", () => {
    expect(labels(m)).toEqual(["Facturar", "Revisar y facturar"]);
    expect(m).toMatch(/bg-clinical-blue[^>]*>Facturar</);
    expect(m).toMatch(/border-input-border[^>]*>Revisar y facturar</);
    expect(m.match(/border-transparent bg-clinical-blue /g)).toHaveLength(1); // un solo botón sólido por fila
    expect(m).not.toContain("aria-disabled");
    expect(m).not.toContain("<span class=\"block");
  });
  it("sin aviso: no falta nada", () => { expect(m).not.toContain("underline"); });
  it("disableActions deshabilita los dos", () => {
    const d = cell(queued("a"), withReading(reading()), true);
    expect(d.match(/disabled=""/g)).toHaveLength(2);
  });
});

describe("QueueRowActions — fila no lista: los tres controles; «Facturar» gris y el motivo debajo", () => {
  const m = cell(queued("a"), withReading(BLOCKED));
  it("[Facturar] gris (aria-disabled enfocable, no `disabled`) con los motivos en el title, y [Revisar y facturar] sólido y activo", () => {
    expect(labels(m).slice(0, 2)).toEqual(["Facturar", "Revisar y facturar"]);
    expect(m).toMatch(/<button[^>]*aria-disabled="true"[^>]*title="Correo del cliente vacío o inválido · Teléfono incompleto"[^>]*>Facturar</);
    expect(m).not.toMatch(/<button[^>]*[^-]disabled=""[^>]*>Facturar</);
    expect(m).not.toMatch(/bg-clinical-blue[^>]*>Facturar</);
    expect(m).toMatch(/bg-clinical-blue[^>]*>Revisar y facturar</);
  });
  it("el aviso va debajo: botón en ámbar con icono (no un enlace subrayado) y la lista completa en su title", () => {
    expect(m).toMatch(/<button[^>]*text-status-draft-text[^>]*title="Correo del cliente vacío o inválido · Teléfono incompleto"[^>]*><svg[^>]*aria-hidden="true"[^>]*>.*Correo del cliente vacío o inválido \+1</);
    expect(m).not.toMatch(/(^|[ "])underline/);
  });
  it("falta mapear: el aviso dice cuántos productos, aunque la regla los muestre ya en Estado", () => {
    const one = cell(queued("a"), withReading({ ...BLOCKED, unmappedCount: 1, note: null, noteReasons: [], reasons: ["«X» no tiene producto en Siigo"], focus: { target: "qe-unmapped" } }));
    expect(labels(one)).toEqual(["Facturar", "Revisar y facturar", "Falta mapear 1 producto"]);
    const many = cell(queued("a"), withReading({ ...BLOCKED, unmappedCount: 3, note: null, noteReasons: [], focus: { target: "qe-unmapped" } }));
    expect(labels(many)[2]).toBe("Falta mapear 3 productos");
  });
  it("sin nada que decir (los motivos los da el estado) no hay aviso", () => {
    const quiet = cell(queued("a"), withReading({ ...BLOCKED, unmappedCount: 0, note: null, noteReasons: [], focus: undefined }));
    expect(labels(quiet)).toEqual(["Facturar", "Revisar y facturar"]);
  });
  it("[Revisar y facturar] usa el predicado y el title de hoy (revertida ⇒ deshabilitado y neutro)", () => {
    const rev = cell(queued("a", { fullyReversed: true }), withReading(BLOCKED));
    expect(rev).toMatch(/disabled=""[^>]*title="Esta consulta fue facturada y luego revertida[^"]*"[^>]*>Revisar y facturar</);
    expect(rev).not.toMatch(/bg-clinical-blue[^>]*>Revisar y facturar</);
  });
});

describe("QueueRowActions — menú «⋯» con «Ya está en Siigo» (mockup 26-A)", () => {
  const ID = "11260004509"; // `canDismissRow` solo acepta números de factura
  const wr = (r: EmitReadiness) => direct({ readings: new Map([[ID, r]]) });
  const dcell = (d: QueueDirect | undefined, extra = {}) => renderToStaticMarkup(createElement(QueueRowActions, { row: queued(ID), onReview: noop, direct: d, dismiss: true, ...extra }));
  it("cerrado: botón «⋯» con aria-label, aria-haspopup y sin el texto «Ya está en Siigo» a la vista", () => {
    const m = dcell(wr(reading()));
    expect(m).toMatch(/<button[^>]*aria-label="Más acciones"[^>]*aria-haspopup="menu"|<button[^>]*aria-haspopup="menu"[^>]*aria-label="Más acciones"/);
    expect(m).toMatch(/aria-expanded="false"/);
    expect(m).not.toContain("Ya está en Siigo");
    expect(m).not.toContain('role="menu"');
  });
  it("el «⋯» va después de los botones; el sólido sigue siendo uno solo", () => {
    const m = dcell(wr(reading()));
    expect(m.indexOf("Facturar")).toBeLessThan(m.indexOf("Más acciones"));
    expect(m.indexOf("Revisar y facturar")).toBeLessThan(m.indexOf("Más acciones"));
    expect(m.match(/border-transparent bg-clinical-blue /g)).toHaveLength(1);
  });
  it("abierto: role=menu con el elemento «Ya está en Siigo»", () => {
    const m = dcell(wr(reading()), { menuOpen: true });
    expect(m).toContain('role="menu"');
    expect(m).toMatch(/role="menuitem"[^>]*>Ya está en Siigo</);
  });
  it("fila no lista y directo apagado: el «⋯» también va ahí; sin `dismiss` no hay «⋯»", () => {
    expect(dcell(wr(BLOCKED))).toContain("Más acciones");
    expect(dcell(undefined)).toContain("Más acciones");
    expect(cell(queued("a"), withReading(reading()))).not.toContain("Más acciones");
  });
});

describe("QueueRowActions — confirmar «Ya está en Siigo» toma toda la celda (nada del estado anterior queda a la vista)", () => {
  const ID = "11260004509";
  const asking = (d: QueueDirect | undefined, row = queued(ID)) =>
    renderToStaticMarkup(createElement(QueueRowActions, { row, onReview: noop, direct: d, dismiss: true, dismissStep: "asking" }));
  const ready = direct({ readings: new Map([[ID, reading()]]) });
  const blocked = direct({ readings: new Map([[ID, BLOCKED]]) });
  it("pregunta, [Sí, ya está en Siigo] y [Cancelar]; sin [Facturar], sin [Revisar y facturar], sin «⋯» y sin avisos", () => {
    for (const d of [ready, blocked, undefined]) {
      const m = asking(d);
      expect(m).toContain("¿Ya se facturó en Siigo?");
      expect(labels(m)).toEqual(["Sí, ya está en Siigo", "Cancelar"]);
      expect(m).not.toContain("Revisar y facturar");
      expect(m).not.toContain("Más acciones");
      expect(m).not.toContain("Correo del cliente");
    }
  });
  it("el texto se parte en líneas (no queda cortado por el `nowrap` de la celda)", () => {
    expect(asking(ready)).toMatch(/whitespace-normal[^>]*>¿Ya se facturó en Siigo\?/);
  });
  it("un solo botón sólido: el de confirmar", () => {
    expect(asking(ready).match(/border-transparent bg-clinical-blue /g)).toHaveLength(1);
  });
});

describe("QueueRowActions — contado (P1) y fila sin lectura", () => {
  it("contado: solo [Revisar y facturar] (sólido, es la única acción), sin [Facturar] gris y sin aviso", () => {
    const m = cell(queued("a"), { ...withReading(BLOCKED), paymentMode: "contado" });
    expect(labels(m)[0]).toBe("Revisar y facturar");
    expect(labels(m)).not.toContain("Facturar");
    expect(m).toMatch(/bg-clinical-blue[^>]*>Revisar y facturar</);
    expect(m).not.toContain("aria-disabled");
  });
  it("sin lectura de la fila: nunca [Facturar] habilitado", () => {
    expect(labels(cell(queued("a"), direct()))).toEqual(["Revisar y facturar"]);
  });
  it("lectura `hidden`: nada, como hoy", () => {
    expect(cell(queued("a"), withReading(reading({ kind: "hidden" })))).toBe("");
  });
});

describe("QueueRowActions — confirmando y emitiendo", () => {
  const confirming: DirectConfirmState = { phase: "confirming", id: "a", signature: "s" };
  it("confirmando: [Sí, emitir $ 62.000] y [Cancelar]; sin [Revisar y facturar] en esa fila", () => {
    expect(labels(cell(queued("a"), withReading(reading(), confirming)))).toEqual(["Sí, emitir $ 62.000", "Cancelar"]);
  });
  it("los botones no se parten ni se montan (importes grandes, D-03c)", () => {
    const m = cell(queued("a"), withReading(reading(), confirming));
    expect(m).toMatch(/whitespace-nowrap[^>]*tabular-nums[^>]*>.*Sí, emitir/);
    expect(m).toMatch(/shrink-0[^>]*>Cancelar</);
  });
  it("confirmando otra fila: esta fila sigue en reposo con sus dos botones", () => {
    expect(labels(cell(queued("a"), withReading(reading(), { phase: "confirming", id: "b", signature: "s" })))).toEqual(["Facturar", "Revisar y facturar"]);
  });
  it("emitiendo: [Emitiendo…] deshabilitado con aria-busy y «Reintentando n de 5»", () => {
    const m = cell(queued("a"), withReading(reading(), { phase: "emitting", id: "a", signature: "s" }, 2), true);
    expect(labels(m)).toEqual(["Emitiendo…"]);
    expect(m).toMatch(/<button[^>]*disabled=""[^>]*aria-busy="true"|<button[^>]*aria-busy="true"[^>]*disabled=""/);
    expect(m).toContain("Reintentando 2 de 5");
    expect(m).toContain("animate-spin");
  });
  it("emitiendo sin reintentos: sin la línea de reintento", () => {
    expect(cell(queued("a"), withReading(reading(), { phase: "emitting", id: "a", signature: "s" }), true)).not.toContain("Reintentando");
  });
  it("el importe va en el botón solo si «$ X» tiene ≤ 13 caracteres", () => {
    expect(confirmLabel(62000)).toBe("Sí, emitir $ 62.000");
    expect(confirmLabel(999999999)).toBe("Sí, emitir $ 999.999.999");
    expect(confirmLabel(1254500000)).toBe("Sí, emitir");
    expect(confirmLabel(12450000)).toBe("Sí, emitir $ 12.450.000");
  });
});

describe("QueueRowActions — aviso de cambio y franja de confirmación", () => {
  it("«Cambió en Provet o en el estado · revise» se ve en la fila que se invalidó", () => {
    const m = cell(queued("a"), withReading(reading(), { phase: "idle", last: { id: "a", reason: "changed" } }));
    expect(m).toContain("Cambió en Provet o en el estado · revise");
    expect(cell(queued("b"), withReading(reading(), { phase: "idle", last: { id: "a", reason: "changed" } }))).not.toContain("Cambió");
  });
  it("la franja: total, cliente, documento, correo, forma de pago y modo", () => {
    const m = renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement(DirectConfirmStrip, { summary: SUMMARY, colSpan: 9 }))));
    expect(m).toContain("Emitir factura electrónica de <b>$ 62.000</b> a <b>Ana Ruiz</b>");
    expect(m).toContain("CC 52.111.222");
    expect(m).toContain("ana@correo.com");
    expect(m).toContain("<b>Crédito — abono en Siigo Nube</b>");
    expect(m).toContain("Modo <b>Producción</b>: va a la DIAN.");
    expect(m).toContain('colSpan="9"');
    expect(m).toMatch(/border-clinical-blue/);
  });
  it("modo Pruebas: «no va a la DIAN»", () => {
    const m = renderToStaticMarkup(createElement("table", null, createElement("tbody", null, createElement(DirectConfirmStrip, { summary: { ...SUMMARY, mode: "sandbox" }, colSpan: 9 }))));
    expect(m).toContain("Modo <b>Pruebas</b>: no va a la DIAN.");
  });
});

describe("directAnnouncement — el único aria-live de la cola", () => {
  const r = new Map([["a", reading()]]);
  it("confirmando anuncia el resumen; emitiendo, la emisión; cancelar, el motivo", () => {
    expect(directAnnouncement({ phase: "confirming", id: "a", signature: "s" }, r)).toContain("$ 62.000");
    expect(directAnnouncement({ phase: "emitting", id: "a", signature: "s" }, r)).toBe("Emitiendo la factura de a");
    expect(directAnnouncement({ phase: "idle", last: { id: "a", reason: "gone" } }, r)).toBe("Se canceló la confirmación de #a");
    expect(directAnnouncement(IDLE, r)).toBe("");
  });
});

describe("ConsultationQueue — con `direct` encendido", () => {
  const rows = [queued("a"), queued("b")];
  const props = (state: DirectConfirmState) => ({ direct: direct({ readings: new Map([["a", reading()], ["b", BLOCKED]]), state }) });
  it("cada fila según su lectura; un solo aria-live oculto", () => {
    const m = renderToStaticMarkup(createElement(ConsultationQueue, { rows, ...props(IDLE) }));
    expect(m.match(/aria-disabled="true"/g)).toHaveLength(1);
    expect(m.match(/aria-live="polite"/g)?.length).toBeGreaterThanOrEqual(1);
  });
  it("confirmando: la franja va bajo la fila confirmada y solo ahí", () => {
    const m = renderToStaticMarkup(createElement(ConsultationQueue, { rows, ...props({ phase: "confirming", id: "a", signature: "s" }) }));
    expect(m.match(/Emitir factura electrónica de/g)).toHaveLength(1);
    expect(m.indexOf("Emitir factura electrónica")).toBeGreaterThan(m.indexOf('title="a"'));
    expect(m.indexOf("Emitir factura electrónica")).toBeLessThan(m.indexOf('title="b"'));
  });
});
