import type { ServiceHealth, ServiceName, ServiceState } from "@/schemas/health";

export interface HealthSummary {
  tone: "err" | "warn" | "info" | "ok";
  title: string;
  hint?: string;
}

/** Resumen según el peor estado y el servicio afectado (M-09): nunca verde si algún servicio falla (AJ-01: la DIAN también cuenta). */
export function summarizeHealth(services: ServiceHealth[]): HealthSummary {
  const bad = (name: ServiceName, state: ServiceState) => services.some((s) => s.name === name && s.state === state);
  if (bad("siigo", "offline")) {
    return {
      tone: "err",
      title: "Siigo no responde: por ahora no se pueden emitir facturas ni notas crédito",
      hint: "La cola de Provet sigue funcionando. Espere unos minutos y pulse «Actualizar». Si pasa de 30 minutos, avise al área que corresponde.",
    };
  }
  if (bad("provet", "offline")) {
    return {
      tone: "warn",
      title: "Provet no responde: la cola puede estar desactualizada",
      hint: "Espere unos minutos y pulse «Actualizar». Si pasa de 30 minutos, avise al área que corresponde.",
    };
  }
  if (bad("dian", "offline")) {
    return { tone: "warn", title: "La DIAN no responde (según Siigo): puede emitir, pero las facturas quedarán en «Esperando respuesta»" };
  }
  if (services.some((s) => s.state === "degraded")) {
    return { tone: "warn", title: "Un servicio responde lento: puede facturar, pero algunas acciones pueden tardar" };
  }
  if (services.some((s) => s.state === "unknown")) {
    return { tone: "warn", title: "No se pudo confirmar el estado de algún servicio" };
  }
  return { tone: "ok", title: "Todo funciona: puede facturar" };
}
