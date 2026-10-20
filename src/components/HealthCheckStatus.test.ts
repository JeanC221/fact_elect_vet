import { describe, expect, it } from "vitest";
import { summarizeHealth } from "./HealthCheckStatus";
import type { ServiceHealth, ServiceName, ServiceState } from "@/schemas/health";

function svc(name: ServiceName, state: ServiceState): ServiceHealth {
  return { name, label: name, state, latencyMs: 100, detail: "x", checkedAt: "2026-10-20T15:00:00Z" };
}
const all = (provet: ServiceState, siigo: ServiceState, dian: ServiceState = siigo) => [svc("provet", provet), svc("siigo", siigo), svc("dian", dian)];

describe("summarizeHealth (M-09)", () => {
  it("verde solo si los tres responden", () => {
    expect(summarizeHealth(all("online", "online"))).toMatchObject({ tone: "ok", title: "Todo funciona: puede facturar" });
  });
  it("Siigo caído ⇒ rojo, con la consecuencia", () => {
    const s = summarizeHealth(all("online", "offline"));
    expect(s.tone).toBe("err");
    expect(s.title).toContain("no se pueden emitir facturas ni notas crédito");
  });
  it("Provet caído ⇒ ámbar: la cola puede estar desactualizada", () => {
    expect(summarizeHealth(all("offline", "online"))).toMatchObject({ tone: "warn", title: "Provet no responde: la cola puede estar desactualizada" });
  });
  it("Siigo caído gana sobre Provet caído", () => {
    expect(summarizeHealth(all("offline", "offline")).tone).toBe("err");
  });
  it("lento o sin datos ⇒ nunca verde", () => {
    expect(summarizeHealth(all("online", "degraded")).tone).toBe("warn");
    expect(summarizeHealth(all("unknown", "online")).tone).toBe("warn");
  });
});
