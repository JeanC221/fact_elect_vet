import { describe, it, expect } from "vitest";
import {
  parseCachedMode,
  resolveEmissionGate,
  modeSaveOutcome,
  EMISSION_GATE_MESSAGES,
  emissionModeTag,
  type CachedModeRead,
} from "./emissionModeState";

/**
 * The asymmetry encoded here is the whole point of the module, so it is
 * stated once: a wrongly-cached `sandbox` sets `stamp.send: false` and
 * produces an invoice that is never stamped at the DIAN — a silent failure
 * that yields a legally void document, and one that cannot even be annulled
 * with a credit note until it is stamped. A wrongly-cached `production` sends
 * `stamp.send: true` against a sandbox account, which Siigo refuses with
 * `document_settings` — a loud failure the operator sees immediately.
 *
 * Blocking on unconfirmed `sandbox` is therefore correct; blocking on
 * unconfirmed `production` would stop the clinic invoicing to prevent the
 * lesser of the two failures.
 */

const CACHED = (mode: "sandbox" | "production"): CachedModeRead => ({ source: "cache", mode });

describe("parseCachedMode — distinguishes a confirmed value from a default", () => {
  it("reads a stored sandbox as a real cached value, not as a default", () => {
    const raw = JSON.stringify({ mode: "sandbox", configured: {}, updatedAt: "2026-09-01T00:00:00.000Z" });
    expect(parseCachedMode(raw)).toEqual({ source: "cache", mode: "sandbox" });
  });

  it("reads a stored production", () => {
    const raw = JSON.stringify({ mode: "production", configured: { partnerId: true }, updatedAt: "2026-09-01T00:00:00.000Z" });
    expect(parseCachedMode(raw)).toEqual({ source: "cache", mode: "production" });
  });

  it("reports an absent key as `absent`, never as a cached sandbox", () => {
    expect(parseCachedMode(null)).toEqual({ source: "absent" });
    expect(parseCachedMode("")).toEqual({ source: "absent" });
  });

  it("reports a corrupt blob as `corrupt`, never as a cached sandbox", () => {
    expect(parseCachedMode("{not json")).toEqual({ source: "corrupt" });
    expect(parseCachedMode(JSON.stringify({ mode: "not-a-mode", configured: {}, updatedAt: "x" }))).toEqual({ source: "corrupt" });
    expect(parseCachedMode(JSON.stringify({ mode: "sandbox" }))).toEqual({ source: "corrupt" });
  });
});

describe("resolveEmissionGate — while the mode is still loading", () => {
  it("blocks emission before the request has settled, whatever the cache says", () => {
    const gate = resolveEmissionGate({ settled: false, serverMode: null, cached: CACHED("production") });
    expect(gate).toMatchObject({ canEmit: false, modeConfirmed: false, reason: "loading" });
  });
});

describe("resolveEmissionGate — server answered", () => {
  it("confirms and allows when the server returned production", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: "production", cached: CACHED("sandbox") });
    expect(gate).toMatchObject({ mode: "production", modeConfirmed: true, canEmit: true, reason: "confirmed" });
  });

  it("confirms and allows when the server returned sandbox — a confirmed sandbox is a fact, not a default", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: "sandbox", cached: { source: "absent" } });
    expect(gate).toMatchObject({ mode: "sandbox", modeConfirmed: true, canEmit: true, reason: "confirmed" });
  });

  it("lets the server override a stale cache", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: "sandbox", cached: CACHED("production") });
    expect(gate.mode).toBe("sandbox");
  });
});

describe("resolveEmissionGate — server unreachable (503 / network)", () => {
  it("BLOCKS on a cached sandbox: the real mode could be production, and emitting unstamped fails silently", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: null, cached: CACHED("sandbox") });
    expect(gate).toMatchObject({ mode: "sandbox", modeConfirmed: false, canEmit: false, reason: "cached_sandbox" });
  });

  it("ALLOWS on a cached production with a warning: the wrong-way failure is a loud Siigo rejection", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: null, cached: CACHED("production") });
    expect(gate).toMatchObject({ mode: "production", modeConfirmed: false, canEmit: true, reason: "cached_production" });
  });

  it("BLOCKS when there is no cache at all — a new device, incognito or cleared cache", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: null, cached: { source: "absent" } });
    expect(gate).toMatchObject({ mode: "sandbox", modeConfirmed: false, canEmit: false, reason: "unconfirmed" });
  });

  it("BLOCKS on a corrupt cache rather than reading its sandbox fallback as a decision", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: null, cached: { source: "corrupt" } });
    expect(gate).toMatchObject({ canEmit: false, reason: "unconfirmed" });
  });

  it("BLOCKS during SSR, where no cache can be read at all", () => {
    const gate = resolveEmissionGate({ settled: true, serverMode: null, cached: { source: "ssr" } });
    expect(gate).toMatchObject({ canEmit: false, reason: "unconfirmed" });
  });
});

describe("resolveEmissionGate — mode fallback never invents a value", () => {
  it("falls back to sandbox for the mode field when nothing is known, but never reports it as confirmed", () => {
    for (const source of ["absent", "corrupt", "ssr"] as const) {
      const gate = resolveEmissionGate({ settled: true, serverMode: null, cached: { source } });
      expect(gate.mode, `${source} keeps the historical sandbox default`).toBe("sandbox");
      expect(gate.modeConfirmed, `${source} must never be confirmed`).toBe(false);
    }
  });

  it("only ever reports modeConfirmed when the server actually answered", () => {
    const confirmed = resolveEmissionGate({ settled: true, serverMode: "production", cached: { source: "absent" } });
    const unconfirmed = resolveEmissionGate({ settled: true, serverMode: null, cached: CACHED("production") });
    expect(confirmed.modeConfirmed).toBe(true);
    expect(unconfirmed.modeConfirmed).toBe(false);
  });
});

describe("modeSaveOutcome — the credentials page claims success only on a 2xx", () => {
  it("reports a stored production mode", () => {
    expect(modeSaveOutcome({ ok: true, status: 200 }, "production")).toEqual({
      saved: true,
      message: "Modo Producción guardado en el servidor",
    });
  });

  it("does not claim success on a network failure", () => {
    const outcome = modeSaveOutcome(null, "production");
    expect(outcome.saved).toBe(false);
    expect(outcome.message).toContain("No se guardó el modo Producción");
    expect(outcome.message).toContain("sin conexión");
  });

  it("names the admin requirement on a 403", () => {
    const outcome = modeSaveOutcome({ ok: false, status: 403 }, "production");
    expect(outcome.saved).toBe(false);
    expect(outcome.message).toContain("administrador");
  });

  it("surfaces any other status", () => {
    const outcome = modeSaveOutcome({ ok: false, status: 500 }, "sandbox");
    expect(outcome).toEqual({
      saved: false,
      message: "No se guardó el modo Pruebas (el servidor respondió 500). El modo vigente no cambió; recargue y vuelva a intentarlo.",
    });
  });
});

describe("emissionModeTag — header tag mirrors the server, never a literal", () => {
  it("labels each server answer", () => {
    expect(emissionModeTag("production")).toEqual({ kind: "production", label: "Producción · facturas reales" });
    expect(emissionModeTag("sandbox")).toEqual({ kind: "sandbox", label: "Pruebas · no van a la DIAN" });
  });

  it("does not guess when the server did not answer", () => {
    expect(emissionModeTag(null)).toEqual({ kind: "unknown", label: "Modo sin confirmar" });
  });
});

describe("EMISSION_GATE_MESSAGES (M-18) — palabras de recepción", () => {
  it("sin «Sandbox», «sandbox» ni «timbr…»; los bloqueos dicen que la emisión queda bloqueada", () => {
    for (const m of Object.values(EMISSION_GATE_MESSAGES)) {
      if (m === null) continue;
      expect(m).not.toMatch(/sandbox|timbr/i);
    }
    expect(EMISSION_GATE_MESSAGES.unconfirmed).toBe(
      "No se pudo confirmar si la app está en Producción o en Pruebas. Para no emitir una factura sin validez, la emisión queda bloqueada.",
    );
    expect(EMISSION_GATE_MESSAGES.cached_sandbox).toContain("la emisión queda bloqueada");
    expect(EMISSION_GATE_MESSAGES.loading).toBe("Verificando si la app está en Producción o en Pruebas…");
  });
});

describe("resolveEmissionGate — Siigo catalog (C-12)", () => {
  const confirmed = { settled: true, serverMode: "production" as const, cached: { source: "absent" as const } };

  it("without a catalog input the gate is mode-only, as before", () => {
    expect(resolveEmissionGate(confirmed)).toMatchObject({ canEmit: true, reason: "confirmed" });
  });

  it("the server catalog changes nothing", () => {
    expect(resolveEmissionGate({ ...confirmed, catalog: { settled: true, source: "server" } })).toMatchObject({ canEmit: true, reason: "confirmed" });
  });

  it("blocks while the catalog is loading, even with the mode confirmed", () => {
    expect(resolveEmissionGate({ ...confirmed, catalog: { settled: false, source: "none" } })).toMatchObject({ canEmit: false, modeConfirmed: true, reason: "catalog_loading" });
  });

  it("blocks when there is no catalog at all — never emit with an empty one", () => {
    expect(resolveEmissionGate({ ...confirmed, catalog: { settled: true, source: "none" } })).toMatchObject({ canEmit: false, reason: "catalog_missing" });
  });

  it("emits with the local copy in Pruebas, under a warning", () => {
    const sandbox = { ...confirmed, serverMode: "sandbox" as const };
    expect(resolveEmissionGate({ ...sandbox, catalog: { settled: true, source: "local_fallback" } })).toMatchObject({ canEmit: true, reason: "catalog_local" });
  });

  it("in Producción the local copy never emits — confirmed or last-known mode", () => {
    expect(resolveEmissionGate({ ...confirmed, catalog: { settled: true, source: "local_fallback" } })).toMatchObject({ canEmit: false, reason: "catalog_unconfirmed" });
    const cachedProd = { settled: true, serverMode: null, cached: { source: "cache" as const, mode: "production" as const } };
    expect(resolveEmissionGate({ ...cachedProd, catalog: { settled: true, source: "local_fallback" } })).toMatchObject({ canEmit: false, reason: "catalog_unconfirmed" });
  });

  it("a blocked mode keeps its own reason", () => {
    const unconfirmed = { settled: true, serverMode: null, cached: { source: "absent" as const } };
    expect(resolveEmissionGate({ ...unconfirmed, catalog: { settled: true, source: "none" } })).toMatchObject({ canEmit: false, reason: "unconfirmed" });
  });

  it("every reason has a message slot (null only for confirmed)", () => {
    for (const reason of ["catalog_loading", "catalog_missing", "catalog_local", "catalog_unconfirmed"] as const) expect(EMISSION_GATE_MESSAGES[reason]).toEqual(expect.any(String));
  });
});
