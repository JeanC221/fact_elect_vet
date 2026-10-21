import { credentialsConfigSchema, type EnvironmentMode } from "@/mappers/credentials";
import { CATALOG_MISSING_MESSAGE, type CatalogSource } from "@/mappers/siigoCatalogSnapshot";

/**
 * Emission-mode gate state — pure, side-effect free.
 *
 * Two concepts that used to be fused into one `isModeReady` flag:
 *
 *  - "I finished trying to load the mode"  -> `isModeReady`, kept in the hook.
 *  - "the server told me the mode in this session" -> `modeConfirmed`, here.
 *
 * The old flag was set to true even when `GET /api/emission-mode` failed, so
 * the emission gate opened on a mode nobody had confirmed. On a device with no
 * cache that mode is the `"sandbox"` default, and `stampSendFor("sandbox")` is
 * false, so the invoice is never stamped at the DIAN.
 *
 * The other half of the fix is that a cached mode must be distinguishable from
 * a defaulted one. `parseCachedMode` returns a discriminated result precisely
 * so that "no cache" and "cached sandbox" can never be confused: treating the
 * former as the latter would be treating a default as data.
 */

/** Where the client's idea of the mode came from, when the server did not answer. */
export type CachedModeRead =
  | { source: "cache"; mode: EnvironmentMode }
  | { source: "absent" }
  | { source: "corrupt" }
  | { source: "ssr" };

export type EmissionGateReason =
  /** The mode request has not settled yet. */
  | "loading"
  /** The server answered in this session. */
  | "confirmed"
  /** Server unreachable; a real cached `production` is being trusted, with a warning. */
  | "cached_production"
  /** Server unreachable; the cache says `sandbox`, which cannot be trusted. */
  | "cached_sandbox"
  /** Server unreachable and there is no usable cache at all. */
  | "unconfirmed"
  /** C-12: the mode is fine but the Siigo catalog has not been read yet. */
  | "catalog_loading"
  /** C-12: no Siigo catalog at all (server empty/unreachable and no local copy): nothing can be emitted. */
  | "catalog_missing"
  /** C-12: emitting with this PC's own copy of the catalog, with a warning (Pruebas only). */
  | "catalog_local"
  /** C-12: Producción and the server catalog could not be read: this PC's copy is never used for real invoices. */
  | "catalog_unconfirmed";

export interface EmissionGate {
  /** Mode the emission mapper should use. Falls back to the historical `sandbox` default. */
  mode: EnvironmentMode;
  /** True only when the server returned a mode during this session. */
  modeConfirmed: boolean;
  /** Whether invoice emission may proceed. Credit notes are NOT gated — see creditNote.ts. */
  canEmit: boolean;
  reason: EmissionGateReason;
}

/**
 * Parse the `fact_vet.credentialsConfig` blob into a discriminated read.
 *
 * Mirrors the previous `readMode()` byte for byte on the happy path; the only
 * change is that the three failure cases now report themselves instead of all
 * collapsing into the string `"sandbox"`.
 */
export function parseCachedMode(raw: string | null): CachedModeRead {
  if (!raw) return { source: "absent" };
  try {
    return { source: "cache", mode: credentialsConfigSchema.parse(JSON.parse(raw)).mode };
  } catch {
    return { source: "corrupt" };
  }
}

interface EmissionGateInput {
  /** The mode request has finished, successfully or not (the old `isModeReady`). */
  settled: boolean;
  /** Mode returned by GET /api/emission-mode, or null when the request failed. */
  serverMode: EnvironmentMode | null;
  cached: CachedModeRead;
  /**
   * C-12: where the Siigo catalog came from. Omitted = not part of the decision (the gate is mode-only).
   * It only ever blocks a gate the mode would have opened; a mode warning keeps priority.
   */
  catalog?: { settled: boolean; source: CatalogSource };
}

/**
 * Decide whether emission may proceed.
 *
 * The sandbox/production asymmetry is deliberate and is the reason this is not
 * a symmetric "block unless confirmed" rule:
 *
 *  - A wrong `sandbox` emits `stamp.send: false`. The invoice looks successful,
 *    is never stamped, has no legal validity, and cannot be annulled with a
 *    credit note until it is stamped. Silent, and expensive to unwind.
 *  - A wrong `production` emits `stamp.send: true` against an account that is
 *    not configured for it. Siigo refuses with `document_settings` before any
 *    document exists. Loud, and free to unwind.
 *
 * So an unconfirmed `sandbox` blocks and an unconfirmed `production` proceeds
 * under a visible warning. Blocking both would stop a clinic from invoicing in
 * order to prevent the cheaper of the two failures.
 */
export function resolveEmissionGate({ settled, serverMode, cached, catalog }: EmissionGateInput): EmissionGate {
  const byMode = resolveModeGate({ settled, serverMode, cached });
  if (!catalog || !byMode.canEmit) return byMode;
  if (!catalog.settled) return { ...byMode, canEmit: false, reason: "catalog_loading" };
  if (catalog.source === "none") return { ...byMode, canEmit: false, reason: "catalog_missing" };
  if (catalog.source === "local_fallback") {
    // A copy kept in this browser has no environment mark: it may hold Sandbox ids and taxes. In Producción
    // (confirmed or last known) a real, DIAN-bound invoice is never built from it.
    if (byMode.mode === "production") return { ...byMode, canEmit: false, reason: "catalog_unconfirmed" };
    if (byMode.reason === "confirmed") return { ...byMode, reason: "catalog_local" };
  }
  return byMode;
}

function resolveModeGate({ settled, serverMode, cached }: Omit<EmissionGateInput, "catalog">): EmissionGate {
  if (!settled) {
    return { mode: cachedOrDefault(cached), modeConfirmed: false, canEmit: false, reason: "loading" };
  }
  if (serverMode) {
    return { mode: serverMode, modeConfirmed: true, canEmit: true, reason: "confirmed" };
  }
  if (cached.source === "cache") {
    const trusted = cached.mode === "production";
    return {
      mode: cached.mode,
      modeConfirmed: false,
      canEmit: trusted,
      reason: trusted ? "cached_production" : "cached_sandbox",
    };
  }
  return { mode: "sandbox", modeConfirmed: false, canEmit: false, reason: "unconfirmed" };
}

/** Historical default preserved for the `mode` field: a blocked gate still needs a value. */
function cachedOrDefault(cached: CachedModeRead): EnvironmentMode {
  return cached.source === "cache" ? cached.mode : "sandbox";
}

/** Spanish copy for each blocked/warned state. Pure lookup — the UI only renders it. */
export const EMISSION_GATE_MESSAGES: Record<EmissionGateReason, string | null> = {
  loading: "Verificando si la app está en Producción o en Pruebas…",
  confirmed: null,
  cached_production:
    "No se pudo confirmar el modo con el servidor. Se usa el último modo conocido: Producción, así que la factura será real y llegará a la DIAN. Si el servidor sigue sin responder, avise a administración.",
  cached_sandbox:
    "No se pudo confirmar si la app está en Producción o en Pruebas. El último modo conocido es Pruebas (no llega a la DIAN) y el real podría ser Producción. Para no emitir una factura sin validez, la emisión queda bloqueada.",
  unconfirmed:
    "No se pudo confirmar si la app está en Producción o en Pruebas. Para no emitir una factura sin validez, la emisión queda bloqueada.",
  catalog_loading: "Cargando el catálogo de Siigo…",
  catalog_missing: CATALOG_MISSING_MESSAGE,
  catalog_unconfirmed:
    "No se pudo leer el catálogo de Siigo del servidor. En Producción no se emite con la copia guardada en este equipo (puede ser de Pruebas). Reintente; si sigue igual, avise a administración.",
  catalog_local:
    "Se usa la copia del catálogo de Siigo guardada en este equipo porque el servidor no tiene o no entregó uno. Puede estar desactualizada: avise a administración.",
};

/**
 * Outcome of `PUT /api/emission-mode` as the credentials page must report it.
 *
 * The page used to fire the PUT, swallow any failure and show "Credenciales
 * validadas — modo Producción" regardless. At the production cutover that is
 * the one toast an admin relies on, so success is now claimed only on a 2xx.
 * `null` stands for a network failure (the request never got an answer).
 */
export interface ModeSaveOutcome {
  saved: boolean;
  message: string;
}

export function modeSaveOutcome(
  response: { ok: boolean; status: number } | null,
  mode: EnvironmentMode,
): ModeSaveOutcome {
  const label = mode === "production" ? "Producción" : "Pruebas";
  if (response?.ok) return { saved: true, message: `Modo ${label} guardado en el servidor` };
  const why = response === null
    ? "sin conexión con el servidor"
    : response.status === 403
      ? "se requiere sesión de administrador"
      : `el servidor respondió ${response.status}`;
  return {
    saved: false,
    message: `No se guardó el modo ${label} (${why}). El modo vigente no cambió; recargue y vuelva a intentarlo.`,
  };
}

/** What the header tag says about the server-confirmed mode. */
export type EmissionModeTag =
  | { kind: "production"; label: string }
  | { kind: "sandbox"; label: string }
  | { kind: "unknown"; label: string };

/** `serverMode` is the mode GET /api/emission-mode returned, or null when it failed. */
export function emissionModeTag(serverMode: EnvironmentMode | null): EmissionModeTag {
  if (serverMode === "production") return { kind: "production", label: "Producción · facturas reales" };
  if (serverMode === "sandbox") return { kind: "sandbox", label: "Pruebas · no van a la DIAN" };
  return { kind: "unknown", label: "Modo sin confirmar" };
}
