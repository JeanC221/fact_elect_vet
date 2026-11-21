import { describe, expect, it } from "vitest";
import { detailSignature, drawerRowStatus, providerChangedUnderPanel } from "./drawerRowStatus";
import type { QueueStateWire } from "./queueStateWire";

const row = (state: QueueStateWire["state"], reason: QueueStateWire["reason"] = null, invoiceId?: string): QueueStateWire => ({
  state,
  reason,
  message: null,
  ...(invoiceId ? { invoiceId } : {}),
});

describe("drawerRowStatus", () => {
  it("is silent without a verified server state", () => {
    expect(drawerRowStatus(row("FACTURADO"), "unavailable")).toBeNull();
    expect(drawerRowStatus(row("EN_PROCESO", "emitting"), null)).toBeNull();
    expect(drawerRowStatus(null, "ok")).toBeNull();
    expect(drawerRowStatus(undefined, "ok")).toBeNull();
  });

  it("leaves billable rows alone (soft lock has its own notice)", () => {
    expect(drawerRowStatus(row("PENDIENTE"), "ok")).toBeNull();
    expect(drawerRowStatus(row("PENDIENTE", "rebill"), "ok")).toBeNull();
    expect(drawerRowStatus(row("EN_EDICION", "editing_elsewhere"), "ok")).toBeNull();
  });

  it("F.2 — FUERA_DE_CORTE blocks «Emitir» and offers close, with its own text per reason", () => {
    const before = drawerRowStatus(row("FUERA_DE_CORTE", "before_billing_start"), "ok");
    expect(before).toMatchObject({ tone: "amber", blocksEmit: true, offerClose: true });
    expect(before?.text).toContain("Siigo Nube");
    const unknown = drawerRowStatus(row("FUERA_DE_CORTE", "finalized_at_unknown"), "ok");
    expect(unknown).toMatchObject({ tone: "amber", blocksEmit: true, offerClose: true });
    expect(unknown?.text).toContain("avise al área que corresponde");
  });

  it("EN_PROCESO emitting → amber, blocks, no close", () => {
    const s = drawerRowStatus(row("EN_PROCESO", "emitting"), "ok");
    expect(s).toMatchObject({ tone: "amber", blocksEmit: true, offerClose: false });
    expect(s?.text).toContain("emitiendo");
  });

  it("names who is emitting or annulling; without a name, «Otro puesto» (Q6)", () => {
    const named = (reason: "emitting" | "annulling") => drawerRowStatus({ ...row("EN_PROCESO", reason), attemptName: "Andrea" }, "ok")?.text;
    expect(named("emitting")).toBe("Andrea está emitiendo esta factura en este momento. Espere; no la emita aquí.");
    expect(named("annulling")).toContain("Andrea está anulando");
    expect(drawerRowStatus(row("EN_PROCESO", "emitting"), "ok")?.text).toMatch(/^Otro puesto está emitiendo/);
  });

  it("EN_PROCESO annulling → amber, says anulando", () => {
    expect(drawerRowStatus(row("EN_PROCESO", "annulling"), "ok")?.text).toContain("anulando");
  });

  it("FACTURADO → green with the invoice number and «Cerrar»", () => {
    const s = drawerRowStatus(row("FACTURADO", null, "FV-1-77"), "ok");
    expect(s).toMatchObject({ tone: "green", blocksEmit: true, offerClose: true });
    expect(s?.text).toContain("factura FV-1-77");
    expect(drawerRowStatus(row("FACTURADO", "dian_pending"), "ok")?.text).not.toContain("undefined");
  });

  it.each(["unknown", "orphan_pending"] as const)("ERROR %s → «no sabemos», blocks", (reason) => {
    const s = drawerRowStatus(row("ERROR", reason), "ok");
    expect(s).toMatchObject({ tone: "amber", blocksEmit: true });
    expect(s?.text).toContain("No sabemos");
  });

  it("ERROR dian_rejected / orphan_annulling / unknown_status all block", () => {
    expect(drawerRowStatus(row("ERROR", "dian_rejected"), "ok")).toMatchObject({ tone: "red", blocksEmit: true });
    expect(drawerRowStatus(row("ERROR", "orphan_annulling"), "ok")).toMatchObject({ tone: "amber", blocksEmit: true });
    expect(drawerRowStatus(row("ERROR", "unknown_status"), "ok")).toMatchObject({ tone: "red", blocksEmit: true });
  });
});

describe("Provet change under the panel", () => {
  const base = { total: 100000, items: [{ code: "A", quantity: 1, lineTotal: 60000 }, { code: "B", quantity: 2, lineTotal: 40000 }] };

  it("same amounts → same signature → no change", () => {
    const a = detailSignature(base);
    expect(providerChangedUnderPanel(a, detailSignature({ ...base, items: [...base.items] }))).toBe(false);
  });

  it("total, quantity, line total or a new line → changed", () => {
    const a = detailSignature(base);
    expect(providerChangedUnderPanel(a, detailSignature({ ...base, total: 110000 }))).toBe(true);
    expect(providerChangedUnderPanel(a, detailSignature({ ...base, items: [{ ...base.items[0], quantity: 2 }, base.items[1]] }))).toBe(true);
    expect(providerChangedUnderPanel(a, detailSignature({ ...base, items: [{ ...base.items[0], lineTotal: 1 }, base.items[1]] }))).toBe(true);
    expect(providerChangedUnderPanel(a, detailSignature({ ...base, items: base.items.slice(0, 1) }))).toBe(true);
  });

  it("no baseline or row gone → not a change", () => {
    expect(providerChangedUnderPanel(null, detailSignature(base))).toBe(false);
    expect(providerChangedUnderPanel(detailSignature(base), null)).toBe(false);
    expect(detailSignature(null)).toBeNull();
  });
});
