import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EMISSION_MODE_CHANGED_EVENT,
  EMISSION_MODE_POLL_MS,
  announceEmissionModeChange,
  nextServerMode,
  nextServerRead,
  subscribeEmissionModeSync,
  type ModeSyncEnv,
} from "./emissionModeSync";

function fakeEnv(visibility: "visible" | "hidden" = "visible") {
  const doc = Object.assign(new EventTarget(), { visibilityState: visibility as string });
  const env: ModeSyncEnv = { win: new EventTarget(), doc };
  return { env, doc };
}

describe("nextServerMode: una relectura que falla no borra el modo confirmado", () => {
  it("toma el modo nuevo del servidor", () => {
    expect(nextServerMode("production", "sandbox")).toBe("sandbox");
    expect(nextServerMode(null, "production")).toBe("production");
  });
  it("si la relectura falla conserva el último modo confirmado", () => {
    expect(nextServerMode("production", null)).toBe("production");
    expect(nextServerMode("sandbox", null)).toBe("sandbox");
  });
  it("sin modo previo y sin respuesta sigue sin confirmar (nunca inventa uno)", () => {
    expect(nextServerMode(null, null)).toBeNull();
  });
});

describe("subscribeEmissionModeSync", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("el aviso de «el modo cambió» dispara la relectura", () => {
    const { env } = fakeEnv();
    const onSync = vi.fn();
    subscribeEmissionModeSync(onSync, env);
    announceEmissionModeChange(env.win);
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(EMISSION_MODE_CHANGED_EVENT).toBe("fact_vet:emission-mode-changed");
  });

  it("al volver a la pestaña relee; al ocultarla no", () => {
    const { env, doc } = fakeEnv("hidden");
    const onSync = vi.fn();
    subscribeEmissionModeSync(onSync, env);
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(onSync).not.toHaveBeenCalled();
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(onSync).toHaveBeenCalledTimes(1);
  });

  it("relee cada minuto solo con la pestaña visible", () => {
    const { env, doc } = fakeEnv("visible");
    const onSync = vi.fn();
    subscribeEmissionModeSync(onSync, env);
    expect(EMISSION_MODE_POLL_MS).toBe(60_000);
    vi.advanceTimersByTime(EMISSION_MODE_POLL_MS);
    expect(onSync).toHaveBeenCalledTimes(1);
    doc.visibilityState = "hidden";
    vi.advanceTimersByTime(EMISSION_MODE_POLL_MS * 3);
    expect(onSync).toHaveBeenCalledTimes(1);
    doc.visibilityState = "visible";
    vi.advanceTimersByTime(EMISSION_MODE_POLL_MS);
    expect(onSync).toHaveBeenCalledTimes(2);
  });

  it("al cancelar la suscripción no queda nada escuchando ni corriendo", () => {
    const { env, doc } = fakeEnv();
    const onSync = vi.fn();
    const stop = subscribeEmissionModeSync(onSync, env);
    stop();
    announceEmissionModeChange(env.win);
    doc.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(EMISSION_MODE_POLL_MS * 2);
    expect(onSync).not.toHaveBeenCalled();
  });

  it("sin navegador (render del servidor) no hace nada y devuelve una función segura", () => {
    expect(() => subscribeEmissionModeSync(vi.fn(), null)()).not.toThrow();
    expect(() => announceEmissionModeChange(null)).not.toThrow();
  });
});

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("quién usa el refresco del modo", () => {
  it("el chip de la barra se suscribe y usa la misma lectura que el cajón", () => {
    const src = read("../components/EmissionModeTag.tsx");
    expect(src).toContain("subscribeEmissionModeSync");
    expect(src).toContain("nextServerMode");
    expect(src).toContain("fetchServerMode");
  });
  it("el cajón de emisión (useEmissionOptions) se suscribe", () => {
    expect(read("./useEmissionOptions.ts")).toContain("subscribeEmissionModeSync");
  });
  it("Credenciales avisa al guardar el modo y ante un 409", () => {
    const src = read("../app/settings/credentials/page.tsx");
    expect(src.match(/announceEmissionModeChange\(\)/g)?.length).toBeGreaterThanOrEqual(2);
  });
  it("la lectura del modo nunca se sirve de una copia del navegador", () => {
    expect(read("./serverModeRead.ts")).toMatch(/fetchServerModeRead[\s\S]{0,400}no-store/);
  });
});

describe("nextServerRead (CE5): la bandera «solo documento» sigue la misma relectura del modo", () => {
  const on = { mode: "production" as const, customerIdOnly: true };
  const off = { mode: "production" as const, customerIdOnly: false };
  it("lo que el servidor confirma gana, bandera incluida", () => {
    expect(nextServerRead(off, on)).toEqual(on);
    expect(nextServerRead(on, off)).toEqual(off);
  });
  it("si la relectura falla queda la última lectura confirmada; sin lectura previa, nada (bandera apagada)", () => {
    expect(nextServerRead(on, null)).toEqual(on);
    expect(nextServerRead(null, null)).toBeNull();
  });
  it("useEmissionOptions la lee de la misma relectura del modo y la expone", () => {
    const src = read("./useEmissionOptions.ts");
    expect(src).toContain("nextServerRead");
    expect(src).toContain("customerIdOnly: read?.customerIdOnly ?? false");
  });
});
