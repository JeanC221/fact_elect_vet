import { describe, expect, it } from "vitest";
import {
  NO_ROW_UPDATED_AT,
  buildModePutBody,
  modeSaveResult,
  readServerExpectation,
} from "@/mappers/emissionModeExpected";

const row = (mode: string, updatedAt = "2026-11-19T10:00:00.000Z") => ({ mode, configured: { partnerId: true }, updatedAt });

describe("readServerExpectation (Plan PC · PC5) — lo que la pantalla leyó del servidor", () => {
  it("fila guardada ⇒ el modo de la fila es el esperado", () => {
    expect(readServerExpectation(row("sandbox"))).toMatchObject({ mode: "sandbox", expectedMode: "sandbox" });
    expect(readServerExpectation(row("production"))).toMatchObject({ mode: "production", expectedMode: "production" });
  });

  it("sin fila (el GET devuelve el default de 1970) ⇒ muestra Pruebas pero espera null", () => {
    expect(readServerExpectation(row("sandbox", NO_ROW_UPDATED_AT))).toMatchObject({ mode: "sandbox", expectedMode: null });
  });

  it("respuesta ilegible o sin modo ⇒ null: no hay nada que esperar y no se adivina", () => {
    expect(readServerExpectation(null)).toBeNull();
    expect(readServerExpectation({})).toBeNull();
    expect(readServerExpectation(row("staging"))).toBeNull();
    expect(readServerExpectation({ error: { code: "storage_unavailable" } })).toBeNull();
  });
});

describe("buildModePutBody", () => {
  const config = { mode: "production" as const, configured: { partnerId: true }, updatedAt: "2026-11-19T10:00:00.000Z" };

  it("lleva expectedMode del servidor, aunque la copia local diga otra cosa", () => {
    const local = readServerExpectation(row("production"));
    const server = readServerExpectation(row("sandbox"));
    expect(local?.expectedMode).toBe("production");
    expect(buildModePutBody(config, server!.expectedMode)).toMatchObject({ mode: "production", expectedMode: "sandbox" });
  });

  it("expectedMode null (sin fila) viaja como null, no se omite", () => {
    const body = buildModePutBody(config, null);
    expect(body).toHaveProperty("expectedMode", null);
  });
});

describe("modeSaveResult", () => {
  it("409 ⇒ mensaje del servidor, no guardado, conflicto y modo actual", () => {
    const message = "El modo de emisión cambió desde otra pestaña o puesto: ahora está en Producción. No se cambió nada.";
    const out = modeSaveResult({ ok: false, status: 409, data: { error: { code: "emission_mode_conflict", message }, currentMode: "production" } }, "sandbox");
    expect(out).toEqual({ saved: false, conflict: true, message });
  });

  it("409 sin mensaje legible ⇒ texto propio en español, nunca «409»", () => {
    const out = modeSaveResult({ ok: false, status: 409, data: null }, "sandbox");
    expect(out.conflict).toBe(true);
    expect(out.message).toContain("cambió");
    expect(out.message).not.toContain("409");
  });

  it("200 y demás casos: igual que modeSaveOutcome, sin conflicto", () => {
    expect(modeSaveResult({ ok: true, status: 200, data: {} }, "production")).toEqual({
      saved: true, conflict: false, message: "Modo Producción guardado en el servidor",
    });
    const net = modeSaveResult(null, "production");
    expect(net).toMatchObject({ saved: false, conflict: false });
    expect(net.message).toContain("sin conexión");
    expect(modeSaveResult({ ok: false, status: 403, data: null }, "production").message).toContain("administrador");
  });
});
