import { useCallback, useEffect, useRef, useState } from "react";
import { fallbackCodeOf, type CatalogMapping } from "@/mappers/catalogMapping";
import { resolveEmissionGate, type CachedModeRead, type EmissionGate } from "@/mappers/emissionModeState";
import type { ProvetToSiigoOptions } from "@/mappers/provetToSiigo";
import { EMPTY_CATALOG, type CatalogLoad } from "@/mappers/siigoCatalogSnapshot";
import {
  CREDENTIALS_KEY,
  FALLBACK_ITEM_CODE_KEY,
  MAPPING_KEY,
  fetchServerMapping,
  loadCatalog,
  pollCatalog,
  pollMapping,
  readCachedMode,
  readFallbackItemCode,
  readLocalCatalog,
  readLocalMapping,
} from "./emissionOptionsStorage";
import { nextServerRead, subscribeEmissionModeSync } from "./emissionModeSync";
import { fetchServerModeRead, type ServerModeRead } from "./serverModeRead";

// Re-exported: settings/mapping/page.tsx imports these storage keys from here.
export {
  SIIGO_PRODUCTS_KEY,
  SIIGO_PAYMENT_TYPES_KEY,
  SIIGO_DOCUMENT_TYPES_KEY,
  SIIGO_SELLERS_KEY,
  FALLBACK_ITEM_CODE_KEY,
} from "./emissionOptionsStorage";

/** ProvetToSiigoOptions plus the emission-mode gate for the multi-device race. */
export interface EmissionOptionsResult extends ProvetToSiigoOptions {
  /**
   * "I finished trying to load the mode" — true after the request settles,
   * successfully or not. Deliberately NOT a permission to emit: use `gate`.
   */
  isModeReady: boolean;
  /**
   * Whether emission may proceed, and why not when it may not. Resolved by the
   * pure `resolveEmissionGate`; `gate.modeConfirmed` is the flag that actually
   * means "the server told me the mode in this session".
   */
  gate: EmissionGate;
  /** Re-asks the server for the mode. There was no refresh path before this. */
  refreshMode: () => Promise<void>;
  customerIdOnly: boolean; // CE5: the server's «solo documento» switch, same read and refresh as the mode; unknown ⇒ off
}

/**
 * C-12 — how often a PC asks the server whether an admin changed the Siigo catalog or the saved mapping. The
 * catalog read is conditional (ETag) and the mapping read is one small row, so a minute costs next to nothing and
 * a catalog edit reaches the other desks without anyone pressing «Sincronizar».
 */
export const CATALOG_POLL_MS = 60_000;

/** First paint, before the server answers: this PC's copy, flagged as such. The gate stays closed until the load settles. */
function initialCatalog(): CatalogLoad {
  const local = readLocalCatalog();
  const has = local.products.length > 0;
  return { ...(has ? local : EMPTY_CATALOG), source: has ? "local_fallback" : "none", version: null, syncedAt: null, warning: null };
}

/** `null` (saved as "none") wins over the legacy key; only a pre-10.11 mapping (`undefined`) reads it. */
function legacyOrSaved(saved: string | null | undefined, legacy: string | undefined): string | undefined {
  return saved === undefined ? legacy : saved ?? undefined;
}

export function useEmissionOptions(): EmissionOptionsResult {
  const [read, setRead] = useState<ServerModeRead | null>(null); // the mode and the CE5 switch, from the same server read
  const [cachedMode, setCachedMode] = useState<CachedModeRead>(readCachedMode);
  const [isModeReady, setIsModeReady] = useState(false);
  const [mapping, setMapping] = useState<CatalogMapping>(readLocalMapping);
  const [catalog, setCatalog] = useState<CatalogLoad>(initialCatalog);
  const [catalogSettled, setCatalogSettled] = useState(false);
  const [fallbackItemCode, setFallbackItemCode] = useState<string | undefined>(readFallbackItemCode);

  const loadMode = useCallback(async () => {
    setRead(await fetchServerModeRead());
    setIsModeReady(true);
  }, []);

  // Relectura silenciosa del modo (sin cerrar la compuerta): si falla, queda el último modo que el servidor confirmó.
  const syncMode = useCallback(async () => {
    const fetched = await fetchServerModeRead();
    setRead((previous) => nextServerRead(previous, fetched));
  }, []);

  const loadCatalogNow = useCallback(async () => {
    const next = await loadCatalog();
    setCatalog(next);
    setCatalogSettled(true);
  }, []);

  // «Reintentar» in the gate banner re-asks for both: the mode and the catalog can each be what blocks.
  const refreshMode = useCallback(async () => {
    setIsModeReady(false);
    setCatalogSettled(false);
    await Promise.all([loadMode(), loadCatalogNow()]);
  }, [loadMode, loadCatalogNow]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [server, fresh] = await Promise.all([fetchServerMapping(), fetchServerModeRead()]);
      if (cancelled) return;
      if (server) {
        setMapping(server);
        try { localStorage.setItem(MAPPING_KEY, JSON.stringify(server)); } catch { /* storage full/unavailable */ }
      }
      // `serverMode` stays null when the request failed. The gate reads that as
      // "unconfirmed" instead of silently trusting the sandbox default.
      setRead(fresh);
      setIsModeReady(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Its own load, not inside the mode/mapping `Promise.all` above: a slow catalog must not hold the mode "loading".
  useEffect(() => {
    let cancelled = false;
    void loadCatalog().then((loaded) => {
      if (cancelled) return;
      setCatalog(loaded);
      setCatalogSettled(true);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === MAPPING_KEY) setMapping(readLocalMapping());
      if (e.key === CREDENTIALS_KEY) {
        // Another tab rewrote the cached mode. That is an admin action, not a
        // server confirmation, so drop the confirmation and re-derive from cache
        // (which is exactly what the previous `setMode(readMode())` did).
        setCachedMode(readCachedMode());
        setRead(null);
        void syncMode(); // y se vuelve a confirmar de inmediato, sin esperar al sondeo
      }
      if (e.key === FALLBACK_ITEM_CODE_KEY) setFallbackItemCode(readFallbackItemCode());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [syncMode]);

  // Un cambio de modo (esta pestaña, otra o otro PC) llega a la pantalla sin F5: aviso al guardar, volver a la pestaña
  // y un sondeo por minuto. El servidor sigue exigiendo que el modo de cada emisión coincida con el guardado.
  useEffect(() => subscribeEmissionModeSync(() => void syncMode()), [syncMode]);

  // Poll: an admin's sync or mapping save reaches this PC within CATALOG_POLL_MS, no manual sync. Ref-fed so the
  // interval never restarts; nothing is polled before the first load settled (a late poll must not be overwritten
  // by an older load) nor while the tab is hidden.
  const latest = useRef({ catalog, mapping, settled: catalogSettled });
  useEffect(() => {
    latest.current = { catalog, mapping, settled: catalogSettled };
  }, [catalog, mapping, catalogSettled]);
  useEffect(() => {
    let cancelled = false;
    let busy = false;
    const tick = async () => {
      if (busy || !latest.current.settled || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const [nextCatalog, nextMapping] = await Promise.all([pollCatalog(latest.current.catalog), pollMapping(latest.current.mapping)]);
        if (cancelled) return;
        if (nextCatalog) setCatalog(nextCatalog);
        if (nextMapping) {
          setMapping(nextMapping);
          try { localStorage.setItem(MAPPING_KEY, JSON.stringify(nextMapping)); } catch { /* storage full/unavailable */ }
        }
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void tick(), CATALOG_POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const gate = resolveEmissionGate({
    settled: isModeReady,
    serverMode: read?.mode ?? null,
    cached: cachedMode,
    catalog: { settled: catalogSettled, source: catalog.source },
  });

  return {
    mapping,
    siigoProducts: catalog.products,
    siigoPaymentTypes: catalog.paymentTypes,
    mode: gate.mode,
    isModeReady,
    gate,
    refreshMode, customerIdOnly: read?.customerIdOnly ?? false,
    // 10.11: the saved mapping's `__fallback__` entry wins; the legacy
    // per-device key only covers a mapping not yet saved since the migration.
    fallbackItemCode: legacyOrSaved(fallbackCodeOf(mapping), fallbackItemCode),
    documentTypeId: mapping.documentTypeId ?? undefined,
    sellerId: mapping.sellerId ?? undefined,
  };
}

/** Active Siigo credit-note (NC) document type id — reads the server (shared) mapping first, falls back to the local cache. */
export async function readCreditNoteDocumentTypeId(): Promise<number | undefined> {
  const server = await fetchServerMapping();
  if (server) return server.creditNoteDocumentTypeId ?? undefined;
  return readLocalMapping().creditNoteDocumentTypeId ?? undefined;
}
