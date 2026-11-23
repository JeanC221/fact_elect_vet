import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DismissAction, RestoreAction } from "@/components/QueueDismissAction";
import { QueueRowActions } from "@/components/QueueRowActions";
import { ConsultationReadOnlySummary } from "@/components/ConsultationReadOnlySummary";
import { rowHasActions } from "@/mappers/queueFilters";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

const mk = (state: string, id = "11260004509"): ConsultationQueueRow => ({
  id, clientId: "c", clientName: "Ana", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [],
  patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: { state, reason: null, message: state === "DESCARTADA" ? "Descartada por Laura" : null },
} as never);
const noop = () => undefined;
const render = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("Plan V · V3.4 — botones", () => {
  it("DismissAction en reposo: solo el «⋯» (mockup 26-A); abierto, el elemento «Ya está en Siigo»", () => {
    const closed = render(createElement(DismissAction, { id: "11260004509" }));
    expect(closed).toContain("Más acciones");
    expect(closed).not.toContain("Ya está en Siigo");
    const html = render(createElement(DismissAction, { id: "11260004509", menuOpen: true }));
    expect(html).toContain("Ya está en Siigo");
    expect(html).not.toContain("Sí, ya está en Siigo");
  });

  it("RestoreAction en reposo: «Volver a la lista»", () => {
    expect(render(createElement(RestoreAction, { id: "11260004509" }))).toContain("Volver a la lista");
  });

  it("QueueRowActions con `dismiss` suma el «⋯» con «Ya está en Siigo» junto a «Facturar»; sin `dismiss` no cambia", () => {
    const withIt = render(createElement(QueueRowActions, { row: mk("PENDIENTE"), onReview: noop, dismiss: true, menuOpen: true }));
    expect(withIt).toContain("Ya está en Siigo");
    expect(withIt).toContain("Facturar");
    const without = render(createElement(QueueRowActions, { row: mk("PENDIENTE"), onReview: noop }));
    expect(without).not.toContain("Ya está en Siigo");
    expect(without).not.toContain("Más acciones");
  });

  it("no ofrece «Ya está en Siigo» donde no se puede descartar (facturada, borrador, id de consulta)", () => {
    for (const row of [mk("FACTURADO"), mk("PENDIENTE", "borrador-17219"), mk("PENDIENTE", "17219")]) {
      expect(render(createElement(QueueRowActions, { row, onReview: noop, dismiss: true, menuOpen: true }))).not.toContain("Ya está en Siigo");
    }
  });
});

describe("Plan V · V3.4 — el ojo", () => {
  it("una descartada no lleva botones (rowHasActions) y se ve con el ojo", () => {
    expect(rowHasActions(mk("DESCARTADA"))).toBe(false);
    expect(rowHasActions(mk("PENDIENTE"))).toBe(true);
  });

  it("el cajón del ojo de una descartada trae «Volver a la lista»; el de otra fila, no", () => {
    const open = (row: ConsultationQueueRow, mobile = false, isAdmin = true) => render(createElement(ConsultationReadOnlySummary, { row, isAdmin, mobile, onClose: noop }));
    expect(open(mk("DESCARTADA"))).toContain("Volver a la lista");
    expect(open(mk("DESCARTADA"), true)).toContain("Volver a la lista");
    // Solo administración: quien no es admin ve el motivo pero no el botón (ni en el celular).
    expect(open(mk("DESCARTADA"), false, false)).not.toContain("Volver a la lista");
    expect(open(mk("DESCARTADA"), true, false)).not.toContain("Volver a la lista");
    expect(open(mk("FACTURADO"))).not.toContain("Volver a la lista");
    expect(open(mk("FUERA_DE_CORTE"))).not.toContain("Volver a la lista");
  });
});
