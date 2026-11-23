import { describe, expect, it } from "vitest";
import { queueReasonView, formatReasonDate } from "@/mappers/queueReasonView";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/** Plan V · V5.2b (mockup 24, V-06/V-07): lo que dejó de verse en la tabla de «Otras» vive en el ojo. */
const mk = (extra: Partial<ConsultationQueueRow> & { state?: string; message?: string | null; reason?: string | null; since?: string } = {}): ConsultationQueueRow => {
  const { state = "PENDIENTE", message = null, reason = null, since, ...rest } = extra;
  return {
    id: "11260004509", clientId: "c", clientName: "Ana", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [],
    patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-11-19T22:40:00Z"),
    finalizedAt: "2026-11-19T22:48:00Z", totalMismatch: null, fullyReversed: false, hasCreditNote: false,
    queueState: { state, reason, message, ...(since ? { since } : {}) }, ...rest,
  } as never;
};

describe("queueReasonView", () => {
  it("Descartada: quién y cuándo (hora de Colombia), sospecha de la app y fecha de finalización", () => {
    const v = queueReasonView(mk({ state: "DESCARTADA", message: "Descartada por Laura Gómez", since: "2026-11-20T15:42:00Z", externalMatch: { kind: "many", names: ["FV-3-20841"] } }));
    expect(v?.title).toBe("Descartada · «Ya está en Siigo»");
    expect(v?.lines).toContain("Descartada por Laura Gómez · 20/11 · 10:42");
    expect(v?.lines).toContain("Sospecha de la app: Posible factura en Siigo · FV-3-20841");
    expect(v?.finalizedLabel).toBe("19/11 · 17:48");
    expect(v?.restorable).toBe(true);
  });
  it("Descartada sin nombre ni fecha: no inventa quién ni cuándo", () => {
    const v = queueReasonView(mk({ state: "DESCARTADA", message: "Descartada" }));
    expect(v?.lines).toEqual(["Descartada"]);
  });
  it("Ya facturada en Siigo: la FV y la razón; sin «Volver a la lista»", () => {
    const v = queueReasonView(mk({ externalMatch: { kind: "one", name: "FV-3-20790" } }));
    expect(v?.title).toBe("Ya facturada en Siigo · FV-3-20790");
    expect(v?.restorable).toBe(false);
  });
  it("Anterior al inicio de la app", () => {
    const v = queueReasonView(mk({ state: "FUERA_DE_CORTE", reason: "before_billing_start", message: "Finalizada en Provet antes del inicio de la app; se factura en Siigo Nube" }));
    expect(v?.title).toBe("Anterior al inicio de la app");
    expect(v?.lines).toEqual(["Se factura en Siigo Nube."]);
  });
  it("Fuera de corte sin fecha de finalización: lo dice y no inventa fecha", () => {
    const v = queueReasonView(mk({ state: "FUERA_DE_CORTE", reason: "finalized_at_unknown", finalizedAt: null }));
    expect(v?.title).toBe("Sin fecha de finalización en Provet");
    expect(v?.finalizedLabel).toBeNull();
  });
  it("Sin cobro", () => {
    const v = queueReasonView(mk({ total: 0 }));
    expect(v?.title).toBe("Sin cobro · total $ 0");
    expect(v?.restorable).toBe(false);
  });
  it("Borrador: sin número de factura y sin fecha de finalización", () => {
    const v = queueReasonView(mk({ id: "borrador-17219", provetStatus: "pending", finalizedAt: null }));
    expect(v?.title).toBe("Borrador en Provet");
    expect(v?.tone).toBe("warn");
    expect(v?.finalizedLabel).toBeNull();
  });
  it("una fila de «Listas» no tiene motivo", () => {
    expect(queueReasonView(mk())).toBeNull();
  });
  it("formatReasonDate rechaza una fecha inválida en voz alta", () => {
    expect(() => formatReasonDate("no-es-fecha")).toThrow();
  });
});
