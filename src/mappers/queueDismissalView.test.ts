import { describe, it, expect } from "vitest";
import { queueStatusView } from "@/components/QueueStateBadge";
import { drawerRowStatus } from "@/mappers/drawerRowStatus";
import { canBillState, type QueueStateWire } from "@/mappers/queueStateWire";

/**
 * Plan V · V3.2 — the client can READ the new DESCARTADA state without
 * offering «Facturar». The real buttons and «Volver a la lista» are V3.4/V5.2b.
 */
const DISMISSED: QueueStateWire = { state: "DESCARTADA", reason: null, message: "Descartada por Andrea", since: "2026-11-20T15:30:00.000Z" };

describe("DESCARTADA in the client (V3.2)", () => {
  it("is never billable", () => {
    expect(canBillState("DESCARTADA")).toBe(false);
  });

  it("the badge says «Ya está en Siigo» with who dismissed it", () => {
    const v = queueStatusView(DISMISSED);
    expect(v.label).toBe("Descartada · ya en Siigo");
    expect(v.note).toMatch(/^Descartada por Andrea/);
    expect(v.technical).toBeNull();
  });

  it("the drawer blocks emission and offers «Cerrar», in Spanish", () => {
    expect(drawerRowStatus(DISMISSED, "ok")).toEqual({
      tone: "amber",
      text: expect.stringMatching(/ya está en Siigo\. No la emita aquí/),
      blocksEmit: true,
      offerClose: true,
    });
  });
});
