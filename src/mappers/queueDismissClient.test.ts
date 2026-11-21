import { describe, expect, it } from "vitest";
import { canDismissRow, dismissFailureMessage, isDismissedRow, QUEUE_DISMISSAL_EVENT } from "@/mappers/queueDismissClient";

const row = (id: string, state: string | null, provetStatus = "closed") =>
  ({ id, provetStatus, queueState: state ? { state, reason: null, message: null } : null }) as never;

describe("Plan V · V3.4 — «Ya está en Siigo» (cliente)", () => {
  it("solo una factura finalizada, con número de 11 dígitos y estado facturable, se puede quitar de «Listas»", () => {
    expect(canDismissRow(row("11260004509", "PENDIENTE"))).toBe(true);
    expect(canDismissRow(row("11260004509", "EN_EDICION"))).toBe(true);
  });

  it("no se ofrece sin estado verificado, ya descartada, facturada, en proceso, fuera de corte, borrador o con id de consulta", () => {
    expect(canDismissRow(row("11260004509", null))).toBe(false);
    for (const s of ["DESCARTADA", "FACTURADO", "EN_PROCESO", "ERROR", "FUERA_DE_CORTE"]) expect(canDismissRow(row("11260004509", s))).toBe(false);
    expect(canDismissRow(row("11260004509", "PENDIENTE", "pending"))).toBe(false);
    expect(canDismissRow(row("borrador-17219", "PENDIENTE"))).toBe(false);
    expect(canDismissRow(row("17219", "PENDIENTE"))).toBe(false);
  });

  it("isDismissedRow solo es verdadero para DESCARTADA", () => {
    expect(isDismissedRow(row("11260004509", "DESCARTADA"))).toBe(true);
    expect(isDismissedRow(row("11260004509", "PENDIENTE"))).toBe(false);
    expect(isDismissedRow(row("11260004509", null))).toBe(false);
  });

  it("el mensaje de error es el del servidor (español) y, sin él, uno humano por estado; nunca crudo", () => {
    expect(dismissFailureMessage(409, { error: { code: "queue_row_claimed", message: "Ya se emitió." } }, "quitar")).toBe("Ya se emitió.");
    expect(dismissFailureMessage(503, null, "quitar")).toMatch(/no respondió|reintente/i);
    expect(dismissFailureMessage(401, null, "quitar")).toMatch(/sesión/i);
    expect(dismissFailureMessage(500, { error: { message: 42 } }, "quitar")).not.toMatch(/500|undefined|\[object/);
    expect(dismissFailureMessage(null, null, "volver")).toMatch(/conexión/i);
  });

  it("el evento tras guardar tiene nombre fijo", () => {
    expect(QUEUE_DISMISSAL_EVENT).toBe("queue-dismissal-changed");
  });
});

describe("needsFullRefresh — «Volver a la lista» no espera al sondeo de 20 s", () => {
  it("sin lectura o sin la fila (corte guardado y sin hechos de Provet en esa instancia) ⇒ refresco completo", async () => {
    const { needsFullRefresh } = await import("@/mappers/queueDismissClient");
    expect(needsFullRefresh("11260004509", null)).toBe(true);
    expect(needsFullRefresh("11260004509", new Map())).toBe(true);
    expect(needsFullRefresh("11260004509", new Map([["otra", {}]]))).toBe(true);
  });
  it("con el estado de la fila ⇒ basta la lectura ligera", async () => {
    const { needsFullRefresh } = await import("@/mappers/queueDismissClient");
    expect(needsFullRefresh("11260004509", new Map([["11260004509", {}]]))).toBe(false);
  });
});
