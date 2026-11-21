import { describe, expect, it } from "vitest";
import { queueStatusView } from "@/components/QueueStateBadge";

describe("F.2 — queueStatusView for FUERA_DE_CORTE", () => {
  it("before the cutoff: «Anterior al inicio de la app», billed in Siigo Nube", () => {
    const v = queueStatusView({ state: "FUERA_DE_CORTE", reason: "before_billing_start", message: "x" });
    expect(v).toMatchObject({ label: "Anterior al inicio de la app", tone: "neutral", icon: "archive", note: "Se factura en Siigo Nube", technical: null });
  });

  it("no finalization date: its own label, asks for administration", () => {
    const v = queueStatusView({ state: "FUERA_DE_CORTE", reason: "finalized_at_unknown", message: "x" });
    expect(v).toMatchObject({ label: "Sin fecha de finalización en Provet", tone: "warn", note: "Avise al área que corresponde" });
  });
});
