import { describe, expect, it } from "vitest";
import {
  billingStartSaveFailure,
  billingStartSituation,
  formatBillingStart,
  inputToIso,
  nowInputValue,
  parseBillingStartResponse,
  toInputValue,
} from "@/mappers/billingStartView";

describe("billingStartView — hora de Colombia", () => {
  it("formatea en UTC-5 con a. m. / p. m. y 12 h", () => {
    expect(formatBillingStart("2026-10-21T11:00:00.000Z")).toBe("21/10/2026 6:00 a. m.");
    expect(formatBillingStart("2026-10-21T17:05:00.000Z")).toBe("21/10/2026 12:05 p. m.");
    expect(formatBillingStart("2026-10-21T05:30:00.000Z")).toBe("21/10/2026 12:30 a. m.");
    expect(formatBillingStart("2026-10-22T04:59:00.000Z")).toBe("21/10/2026 11:59 p. m.");
    expect(formatBillingStart("2026-01-01T04:00:00.000Z")).toBe("31/12/2025 11:00 p. m.");
  });
  it("sin valor o ilegible → null", () => {
    expect(formatBillingStart(null)).toBeNull();
    expect(formatBillingStart("no es fecha")).toBeNull();
  });
  it("toInputValue / inputToIso son inversas y escriben -05:00", () => {
    expect(toInputValue("2026-10-21T11:00:00.000Z")).toBe("2026-10-21T06:00");
    expect(inputToIso("2026-10-21T06:00")).toBe("2026-10-21T06:00:00-05:00");
    expect(new Date(inputToIso("2026-10-21T06:00")!).toISOString()).toBe("2026-10-21T11:00:00.000Z");
    expect(toInputValue(null)).toBe("");
  });
  it("rechaza vacío, formato libre y fechas imposibles", () => {
    for (const bad of ["", "21/10/2026 06:00", "2026-10-21", "2026-02-31T06:00", "2026-10-21T25:00", "2026-13-01T06:00"]) {
      expect(inputToIso(bad)).toBeNull();
    }
  });
  it("«Usar la hora actual» redondea a minuto y usa hora de Colombia", () => {
    expect(nowInputValue(new Date("2026-10-21T11:00:45.000Z"))).toBe("2026-10-21T06:00");
    expect(nowInputValue(new Date("2026-10-22T03:30:00.000Z"))).toBe("2026-10-21T22:30");
  });
});

describe("billingStartView — respuesta del servidor", () => {
  const ok = { billingStartAt: "2026-10-21T11:00:00.000Z", updatedAt: "2026-10-21T10:48:00.000Z", updatedByName: "Laura P." };
  it("acepta la forma de la ruta, con o sin fecha", () => {
    expect(parseBillingStartResponse(ok)).toEqual(ok);
    expect(parseBillingStartResponse({ ...ok, billingStartAt: null, updatedByName: null })?.billingStartAt).toBeNull();
  });
  it("cualquier otra forma → null (nunca «sin fecha»)", () => {
    expect(parseBillingStartResponse(null)).toBeNull();
    expect(parseBillingStartResponse({})).toBeNull();
    expect(parseBillingStartResponse({ ...ok, billingStartAt: "ayer" })).toBeNull();
  });
});

describe("billingStartView — situación de la tarjeta", () => {
  it("con fecha → set; sin fecha: Pruebas informa, Producción y modo desconocido alertan", () => {
    expect(billingStartSituation("production", "2026-10-21T11:00:00.000Z")).toBe("set");
    expect(billingStartSituation("sandbox", null)).toBe("missing_test");
    expect(billingStartSituation("production", null)).toBe("missing_production");
    expect(billingStartSituation(null, null)).toBe("missing_production");
  });
});

describe("billingStartView — fallos del guardado", () => {
  it("400 → error del campo con el texto del servidor", () => {
    expect(billingStartSaveFailure(400, { error: { code: "billing_start_out_of_range", message: "Muy atrás." } })).toEqual({ kind: "field", message: "Muy atrás." });
    expect(billingStartSaveFailure(400, null)).toEqual({ kind: "field", message: "La fecha no es válida." });
  });
  it("409 → conflicto con el valor actual; sin él, null", () => {
    expect(billingStartSaveFailure(409, { error: { message: "Otro admin." }, current: "2026-10-21T12:30:00.000Z" })).toEqual({ kind: "conflict", message: "Otro admin.", current: "2026-10-21T12:30:00.000Z" });
    expect(billingStartSaveFailure(409, {})).toMatchObject({ kind: "conflict", current: null });
  });
  it("503 → no se guardó; 500, 502, red perdida o cuerpo ilegible → incierto, nunca «no se guardó»", () => {
    expect(billingStartSaveFailure(503, { error: { message: "No se pudo guardar." } })).toEqual({ kind: "not_saved", message: "No se pudo guardar." });
    for (const status of [500, 502, 504, 200, null]) {
      const f = billingStartSaveFailure(status, null);
      expect(f.kind).toBe("uncertain");
      expect(JSON.stringify(f)).not.toMatch(/no se guardó/i);
    }
  });
  it("401 y 403 se distinguen", () => {
    expect(billingStartSaveFailure(401, null)).toEqual({ kind: "session" });
    expect(billingStartSaveFailure(403, null)).toEqual({ kind: "forbidden" });
  });
});
