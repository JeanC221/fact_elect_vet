import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueRowActions, type QueueDirect } from "@/components/QueueRowActions";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { IDLE } from "@/mappers/directConfirmState";
import { rowEmitReadiness, type ReadinessContext } from "@/mappers/quickEmitReadiness";

/**
 * La fila de la cola no consulta a Siigo: con la bandera «solo documento» encendida, si lo único que la bloquea es la
 * dirección/ciudad (D22) no avisa nada ni ofrece un «Facturar» gris; queda «Revisar y facturar» (el cajón sí sabe si el
 * cliente existe). Cualquier otro bloqueo o la bandera apagada: la fila de siempre.
 */
const person = { firstName: "María", lastName: "Pérez", organizationName: "", customerType: "0", street: "", city: "Bogotá" };
const row = (over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow => ({
  id: "C1", clientId: "K1", clientName: "María Pérez", clientDoc: "CC 123456789", customer: person, identificationType: "CC", identificationNumber: "123456789",
  email: "a@b.co", phone: "3105550101", items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 50000 }], patientName: "Firulais", total: 50000, paymentMethod: "Pendiente",
  provetStatus: "closed", createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false,
  queueState: { state: "PENDIENTE", reason: null, message: null }, ...over,
});
const CTX: ReadinessContext = { gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: "confirmed" }, documentTypeId: 1, sellerId: 2, unmappedItems: [], paymentMode: "credito" };
const ON: ReadinessContext = { ...CTX, customerIdOnly: true };
const labels = (m: string): string[] => [...m.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((x) => x[1].replace(/<[^>]*>/g, ""));
const cellOf = (r: ConsultationQueueRow, ctx: ReadinessContext): string => {
  const d: QueueDirect = { paymentMode: "credito", readings: new Map([[r.id, rowEmitReadiness(r, ctx)]]), state: IDLE, retryAttempt: 0, onFacturar: () => undefined, onConfirm: () => undefined, onCancel: () => undefined };
  return renderToStaticMarkup(createElement(QueueRowActions, { row: r, onReview: () => undefined, direct: d }));
};

describe("fila con la dirección vacía y la bandera «solo documento»", () => {
  it("bandera encendida y solo D22 ⇒ reviewOnly, sin aviso y un solo botón", () => {
    const read = rowEmitReadiness(row(), ON);
    expect(read.blockers.every((b) => b.code === "D22")).toBe(true);
    expect(read.reviewOnly).toBe(true);
    expect(labels(cellOf(row(), ON))).toEqual(["Revisar y facturar"]);
    expect(cellOf(row(), ON)).not.toContain("Falta dirección");
  });
  it("sin dirección ni ciudad también", () => {
    expect(rowEmitReadiness(row({ customer: { ...person, city: "" } }), ON).reviewOnly).toBe(true);
  });
  it("bandera apagada o ausente ⇒ la fila de hoy (Facturar gris + aviso)", () => {
    for (const ctx of [CTX, { ...CTX, customerIdOnly: false }]) {
      expect(rowEmitReadiness(row(), ctx).reviewOnly).toBeUndefined();
      expect(labels(cellOf(row(), ctx))).toEqual(["Facturar", "Revisar y facturar", expect.stringContaining("Falta dirección")]);
    }
  });
  it("otro bloqueo además de D22 ⇒ la fila de hoy", () => {
    const r = row({ email: "" });
    expect(rowEmitReadiness(r, ON).reviewOnly).toBeUndefined();
    expect(cellOf(r, ON)).toContain("Correo del cliente");
  });
  it("sin bloqueos ⇒ lista, no reviewOnly", () => {
    const r = row({ customer: { ...person, street: "Calle 1 # 2-3" } });
    const read = rowEmitReadiness(r, ON);
    expect(read.kind).toBe("ready");
    expect(read.reviewOnly).toBeUndefined();
  });
});
