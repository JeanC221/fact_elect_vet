import type { EnvironmentMode } from "@/mappers/credentials";

/**
 * Refresco del modo de emisión (Pruebas / Producción) en la pantalla.
 *
 * El modo vive en el servidor. Antes cada pieza (el chip de la barra, el cajón de emisión) lo leía UNA vez al abrir y
 * no se enteraba de un cambio hecho en esta pestaña, en otra o en otro PC hasta pulsar F5. Esto no cambia qué se
 * emite: el servidor sigue comparando el modo de cada emisión con el guardado (`emission_mode_mismatch`). Solo evita
 * que la pantalla muestre un modo viejo.
 *
 * Tres disparadores, el mismo para todos: el aviso de «el modo cambió» (misma pestaña, al guardar), volver a la
 * pestaña, y un sondeo cada minuto mientras la pestaña esté a la vista (como el catálogo, C-12).
 */

export const EMISSION_MODE_CHANGED_EVENT = "fact_vet:emission-mode-changed";
export const EMISSION_MODE_POLL_MS = 60_000;

export interface ModeSyncEnv {
  win: EventTarget;
  doc: EventTarget & { visibilityState: string };
}

function browserEnv(): ModeSyncEnv | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  return { win: window, doc: document };
}

/**
 * Modo que queda en pantalla tras una relectura. Si la relectura falla (`null`) se conserva el último modo que el
 * servidor confirmó: un corte de red de un segundo no debe tumbar la emisión con «no se pudo confirmar el modo».
 * Sin modo previo y sin respuesta sigue «sin confirmar»: nunca se inventa uno.
 */
export function nextServerMode(previous: EnvironmentMode | null, fetched: EnvironmentMode | null): EnvironmentMode | null {
  return fetched ?? previous;
}

/** Quien guarda o descubre un cambio de modo lo avisa; el chip y el cajón de esta pestaña vuelven a leerlo. */
export function announceEmissionModeChange(win: EventTarget | null = browserEnv()?.win ?? null): void {
  win?.dispatchEvent(new Event(EMISSION_MODE_CHANGED_EVENT));
}

/** Llama a `onSync` con cada disparador. Devuelve la función que lo cancela todo. */
export function subscribeEmissionModeSync(onSync: () => void, env: ModeSyncEnv | null = browserEnv()): () => void {
  if (!env) return () => {};
  const { win, doc } = env;
  const visible = () => doc.visibilityState === "visible";
  const onChanged = () => onSync();
  const onVisibility = () => { if (visible()) onSync(); };
  const timer = setInterval(() => { if (visible()) onSync(); }, EMISSION_MODE_POLL_MS);
  win.addEventListener(EMISSION_MODE_CHANGED_EVENT, onChanged);
  doc.addEventListener("visibilitychange", onVisibility);
  return () => {
    clearInterval(timer);
    win.removeEventListener(EMISSION_MODE_CHANGED_EVENT, onChanged);
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}

/**
 * Plan CE · CE5 — mode and «solo documento» switch share one read, so one rule: a failed re-read keeps the last read the
 * server confirmed; with none, there is no mode (`null`) and the switch is OFF — never invented on.
 */
export function nextServerRead<T>(previous: T | null, fetched: T | null): T | null {
  return fetched ?? previous;
}
