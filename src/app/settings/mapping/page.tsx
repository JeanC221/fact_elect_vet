"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, AlertTriangle, CheckCircle2, LogOut, Save } from "lucide-react";
import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { CatalogMapping } from "@/components/CatalogMapping";
import { PaymentMapping } from "@/components/PaymentMapping";
import {
  buildItemMappingRows,
  buildPaymentMappingRows,
  defaultPaymentMapping,
  fallbackCodeOf,
  parseCatalogMapping,
  reconcileMapping,
  serializeCatalogMapping,
  catalogMappingSchema,
  mergeCatalogWithQueueItems,
  preserveSavedCodes,
  setItemMapping,
  snapshotMapping,
  type CatalogMapping as CatalogMappingState,
  type CatalogItemRef,
  type ItemMapping,
  type MergedItemRef,
} from "@/mappers/catalogMapping";
import { PROVET_PAYMENT_METHODS } from "@/mappers/paymentMethods";
import { mockSiigoPaymentTypes } from "@/mocks/siigo";
import { readProducts } from "@/hooks/emissionOptionsStorage";
import { SIIGO_PRODUCTS_KEY, SIIGO_PAYMENT_TYPES_KEY, SIIGO_DOCUMENT_TYPES_KEY, SIIGO_SELLERS_KEY, FALLBACK_ITEM_CODE_KEY } from "@/hooks/useEmissionOptions";
import { EmissionSettings } from "@/components/EmissionSettings";
import type { SiigoPaymentType, SiigoProduct, SiigoDocumentTypeCatalogEntry, SiigoSeller } from "@/schemas/siigo";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { apiRequest } from "@/services/apiClient";
import { DEFAULT_FISCAL_RESPONSIBILITY, FISCAL_CITIES, FISCAL_RESPONSIBILITIES } from "@/mappers/customerFiscalCatalog";

const STORAGE_KEY = "fact_vet.catalogMapping";

// H-17: la lista vive en `@/mappers/paymentMethods`, con su procedencia y su
// test. Estuvo aquí como array literal hasta el 2026-09-22, y por eso nadie
// revisó nunca que ofreciera `Nequi/Daviplata`, que la clínica no acepta.

export default function MappingPage() {
  const [provetItems, setProvetItems] = useState<MergedItemRef[]>([]);
  /**
   * H-16. `true` once `/api/provet-catalog` answered; `false` if it failed;
   * `null` while loading. Anything but `true` is treated as "the catalog is not
   * authoritative right now", which switches on `preserveSavedCodes` — see
   * `itemsToReconcile` below.
   */
  const [catalogAvailable, setCatalogAvailable] = useState<boolean | null>(null);
  const provetMethods = PROVET_PAYMENT_METHODS as string[];

  const [mapping, setMapping] = useState<CatalogMappingState>(() => ({ items: [], payments: defaultPaymentMapping(provetMethods, mockSiigoPaymentTypes), version: 0, updatedAt: new Date().toISOString(), documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null }));
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // 10.11: no mock seed — the saved snapshot is taken from this list, and a
  // fixture code in it would let the server guard accept a code Siigo lacks.
  const [siigoProducts, setSiigoProducts] = useState<SiigoProduct[]>([]);
  const [siigoPaymentTypes, setSiigoPaymentTypes] = useState<SiigoPaymentType[]>(mockSiigoPaymentTypes);
  const [siigoDocumentTypes, setSiigoDocumentTypes] = useState<SiigoDocumentTypeCatalogEntry[]>([]);
  const [siigoSellers, setSiigoSellers] = useState<SiigoSeller[]>([]);
  const [fallbackItemCode, setFallbackItemCode] = useState<string>("");
  const [readWarning, setReadWarning] = useState(false);

  useEffect(() => {
    const liveProducts = readProducts();
    let livePaymentTypes = mockSiigoPaymentTypes;
    let liveDocumentTypes: SiigoDocumentTypeCatalogEntry[] = [];
    let liveSellers: SiigoSeller[] = [];
    try {
      const rawPaymentTypes = window.localStorage.getItem(SIIGO_PAYMENT_TYPES_KEY);
      if (rawPaymentTypes) livePaymentTypes = JSON.parse(rawPaymentTypes) as SiigoPaymentType[];
    } catch { /* corrupt -> mocks */ }
    try {
      const rawDocTypes = window.localStorage.getItem(SIIGO_DOCUMENT_TYPES_KEY);
      if (rawDocTypes) liveDocumentTypes = JSON.parse(rawDocTypes) as SiigoDocumentTypeCatalogEntry[];
    } catch { /* corrupt -> empty, forces re-sync */ }
    try {
      const rawSellers = window.localStorage.getItem(SIIGO_SELLERS_KEY);
      if (rawSellers) liveSellers = JSON.parse(rawSellers) as SiigoSeller[];
    } catch { /* corrupt -> empty, forces re-sync */ }
    setSiigoProducts(liveProducts);
    setSiigoPaymentTypes(livePaymentTypes);
    setSiigoDocumentTypes(liveDocumentTypes);
    setSiigoSellers(liveSellers);
    // 10.11: the fallback code lives in the mapping's `__fallback__` entry.
    // A code only in the legacy per-device key is shown and marked pending, so
    // the next "Guardar" migrates it into the shared mapping.
    const adoptFallback = (source: CatalogMappingState | null) => {
      const saved = source ? fallbackCodeOf(source) : undefined;
      const legacy = window.localStorage.getItem(FALLBACK_ITEM_CODE_KEY)?.trim() ?? "";
      setFallbackItemCode(saved === undefined ? legacy : saved ?? "");
      if (saved === undefined && legacy) setDirty(true);
    };

    // Server (Blob) is the source of truth for the mapping — shared across every
    // device/browser. localStorage is only a fast local cache for offline reads.
    (async () => {
      try {
        const { ok, status, data } = await apiRequest("/api/catalog-mapping");
        if (status === 503) {
          // Storage read genuinely failed — do NOT treat this as "no mapping
          // saved yet". Fall through to the local cache below and warn; the
          // server's own version check on save still prevents a blind overwrite.
          setReadWarning(true);
        } else if (ok) {
          const serverMapping = catalogMappingSchema.parse(data);
          setMapping((m) => ({ ...serverMapping, items: m.items.length ? m.items : serverMapping.items }));
          window.localStorage.setItem(STORAGE_KEY, serializeCatalogMapping(serverMapping));
          adoptFallback(serverMapping);
          setLoaded(true);
          return;
        }
      } catch { /* network error → fall back to local cache below */ }
      const stored = window.localStorage.getItem(STORAGE_KEY);
      let local: CatalogMappingState | null = null;
      if (stored) {
        try {
          const parsed = parseCatalogMapping(stored);
          local = parsed;
          setMapping((m) => ({ ...parsed, items: m.items.length ? m.items : parsed.items }));
        }
        catch { /* corrupt blob → keep seeded defaults */ }
      }
      adoptFallback(local);
      setLoaded(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // H-16: the item source is Provet's master catalog, plus whatever the
        // queue saw that the catalog lacks (the `ROW-` synthetics). The two are
        // fetched independently with `allSettled` on purpose: a queue failure
        // must not hide the catalog, and a catalog failure must not hide the
        // queue. `docs/DISENO_H16_CATALOGO.md`.
        const [queueRes, catalogRes] = await Promise.allSettled([
          apiRequest<{ rows?: ConsultationQueueRow[] }>("/api/consultations"),
          apiRequest<{ items?: CatalogItemRef[] }>("/api/provet-catalog"),
        ]);
        if (cancelled) return;
        const seen = new Set<string>();
        const queueItems: { code: string; name: string }[] = [];
        if (queueRes.status === "fulfilled" && queueRes.value.ok && Array.isArray(queueRes.value.data?.rows)) {
          for (const row of queueRes.value.data.rows) for (const it of row.items) {
            if (!seen.has(it.code)) { seen.add(it.code); queueItems.push({ code: it.code, name: it.name }); }
          }
        }
        const catalog =
          catalogRes.status === "fulfilled" && catalogRes.value.ok && Array.isArray(catalogRes.value.data?.items)
            ? catalogRes.value.data.items
            : null;
        // Without a catalog, the queue items are NOT known to be outside it —
        // merging them against an empty catalog would badge every one of them
        // "fuera del catálogo", a claim nobody measured. They go in as unknown.
        const items: MergedItemRef[] = catalog
          ? mergeCatalogWithQueueItems(catalog, queueItems)
          : queueItems.map((q) => ({ ...q, archived: null, hidden: null, inCatalog: true }));
        setProvetItems(items);
        setCatalogAvailable(catalog !== null);
        const currentProducts = readProducts();
        let currentPaymentTypes = mockSiigoPaymentTypes;
        let currentDocumentTypes: SiigoDocumentTypeCatalogEntry[] = [];
        let currentSellers: SiigoSeller[] = [];
        try {
          const rawPaymentTypes = window.localStorage.getItem(SIIGO_PAYMENT_TYPES_KEY);
          if (rawPaymentTypes) currentPaymentTypes = JSON.parse(rawPaymentTypes) as SiigoPaymentType[];
        } catch { /* corrupt -> mocks */ }
        try {
          const rawDocTypes = window.localStorage.getItem(SIIGO_DOCUMENT_TYPES_KEY);
          if (rawDocTypes) currentDocumentTypes = JSON.parse(rawDocTypes) as SiigoDocumentTypeCatalogEntry[];
        } catch { /* corrupt -> empty */ }
        try {
          const rawSellers = window.localStorage.getItem(SIIGO_SELLERS_KEY);
          if (rawSellers) currentSellers = JSON.parse(rawSellers) as SiigoSeller[];
        } catch { /* corrupt -> empty */ }
        setSiigoProducts(currentProducts);
        setSiigoPaymentTypes(currentPaymentTypes);
        setSiigoDocumentTypes(currentDocumentTypes);
        setSiigoSellers(currentSellers);
        const stored = window.localStorage.getItem(STORAGE_KEY);
        // 10.11: a device that never synced has no catalog to reconcile
        // against; reconciling with `[]` would null every product id and
        // strip the snapshot, and the next "Guardar" would persist that.
        if (stored && currentProducts.length > 0) {
          try {
            const parsed = parseCatalogMapping(stored);
            const toReconcile = catalog ? items : preserveSavedCodes(items, parsed.items);
            setMapping((m) => reconcileMapping({ ...parsed, payments: m.payments }, toReconcile, currentProducts, provetMethods, currentPaymentTypes, currentDocumentTypes, currentSellers));
          } catch { /* corrupt blob → keep current */ }
        }
      } catch { /* unexpected error → item list stays empty; user can still sync catalogs */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * H-16 — the ONE place the reconcile/display source is decided.
   *
   * With the catalog authoritative, `provetItems` is used as-is and
   * `reconcileMapping` may drop a saved code: it belongs to an item removed from
   * Provet. Without it (failed, or still loading), every saved code is kept via
   * `preserveSavedCodes` — otherwise the next "Sincronizar" or "Guardar" would
   * persist the loss of every mapping outside the sync window, which is the
   * defect H-16 exists to close.
   */
  const itemsToReconcile = useCallback(
    (saved: ItemMapping[]): MergedItemRef[] =>
      catalogAvailable === true ? provetItems : preserveSavedCodes(provetItems, saved),
    [catalogAvailable, provetItems],
  );

  const itemRows = useMemo(
    () => buildItemMappingRows(itemsToReconcile(mapping.items), siigoProducts, mapping.items),
    [itemsToReconcile, siigoProducts, mapping.items],
  );
  const paymentRows = useMemo(() => buildPaymentMappingRows(provetMethods, siigoPaymentTypes, mapping.payments), [provetMethods, siigoPaymentTypes, mapping.payments]);

  const handleItemSelect = useCallback((provetCode: string, siigoProductId: string | null) => {
    // H-16: upsert. A plain `.map` silently dropped the choice for any item not
    // already in the saved mapping — see `setItemMapping`.
    setMapping((p) => ({ ...p, items: setItemMapping(p.items, provetCode, siigoProductId) }));
    setDirty(true);
  }, []);

  const handlePaymentSelect = useCallback((provetMethod: string, siigoPaymentTypeId: number | null) => {
    setMapping((p) => ({ ...p, payments: p.payments.map((m) => m.provetMethod === provetMethod ? { ...m, siigoPaymentTypeId } : m) }));
    setDirty(true);
  }, []);

  // 10.11: part of the mapping now — takes effect on "Guardar", for every device.
  const handleFallbackItemCodeChange = useCallback((value: string) => {
    setFallbackItemCode(value);
    setDirty(true);
  }, []);

  const handleSave = useCallback(async () => {
    // 10.11: every mapped item is saved with its product's code and taxes —
    // the server checks the invoice payload against this snapshot (10.12).
    const next = snapshotMapping({ ...mapping, updatedAt: new Date().toISOString() }, siigoProducts, fallbackItemCode);
    try {
      const { ok, status, data } = await apiRequest<{ error?: { code?: string; message?: string }; current?: CatalogMappingState } & CatalogMappingState>("/api/catalog-mapping", {
        method: "PUT",
        body: serializeCatalogMapping(next),
      });
      if (!ok) {
        // 409 = someone else saved a newer version while this device was editing.
        // Pull their version into local state so the edits can be re-applied and
        // retried, instead of leaving this device stuck retrying against a stale version forever.
        if (status === 409 && data?.current) {
          setMapping(data.current);
          // The fallback field is separate state: without this, a retry would
          // write back this device's stale value over the other device's.
          const current = fallbackCodeOf(data.current);
          if (current !== undefined) setFallbackItemCode(current ?? "");
        }
        setToast(data?.error?.message ?? "Error al guardar el mapeo en el servidor");
        setTimeout(() => setToast(null), 4000);
        return;
      }
      const saved = data as CatalogMappingState;
      window.localStorage.setItem(STORAGE_KEY, serializeCatalogMapping(saved));
      // Migrated: the legacy key would otherwise outlive a fallback cleared here.
      window.localStorage.removeItem(FALLBACK_ITEM_CODE_KEY);
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
      window.dispatchEvent(new StorageEvent("storage", { key: FALLBACK_ITEM_CODE_KEY }));
      setFallbackItemCode(fallbackCodeOf(saved) ?? "");
      setMapping(saved); setDirty(false); setToast("Mapeo guardado — visible para todos los dispositivos");
      setTimeout(() => setToast(null), 2500);
    } catch {
      setToast("Error de red al guardar el mapeo");
      setTimeout(() => setToast(null), 2500);
    }
  }, [mapping, siigoProducts, fallbackItemCode]);

  /**
   * Rate-limiting decision (Hallazgo A4) — no cross-session lock.
   *
   * One sync = ~6 Siigo calls (auth + products + payment-types + document
   * types FV/NC + sellers) against a sandbox budget of ~10 req/min, so two
   * admins syncing in the same minute would exceed it. Accepted as-is:
   * this is a manual setup action performed by the single owner account, not
   * a background job, and Siigo's 429 already surfaces as `requests_limit`,
   * which errorTranslator marks retryable and retryWithBackoff handles.
   * The failure mode is a delayed sync, not a duplicated legal document.
   * `isSyncing` still prevents the common case (impatient double-click).
   */
  const handleSyncCatalogs = useCallback(async () => {
    setIsSyncing(true);
    try {
      const { ok, data } = await apiRequest<{ paymentTypes?: SiigoPaymentType[]; products?: SiigoProduct[]; documentTypes?: SiigoDocumentTypeCatalogEntry[]; sellers?: SiigoSeller[]; error?: { message?: string } }>("/api/catalogs/sync", {
        method: "POST",
        body: "{}",
      });
      if (!ok || !data?.paymentTypes || !data?.products || !data?.documentTypes || !data?.sellers) { setToast(data?.error?.message ?? "Error al sincronizar"); setTimeout(() => setToast(null), 2500); return; }
      const next = reconcileMapping(mapping, itemsToReconcile(mapping.items), data.products, provetMethods, data.paymentTypes, data.documentTypes, data.sellers);
      setMapping(next);
      setDirty(true);
      setSiigoProducts(data.products);
      setSiigoPaymentTypes(data.paymentTypes);
      setSiigoDocumentTypes(data.documentTypes);
      setSiigoSellers(data.sellers);
      window.localStorage.setItem(STORAGE_KEY, serializeCatalogMapping(next));
      window.localStorage.setItem(SIIGO_PRODUCTS_KEY, JSON.stringify(data.products));
      window.localStorage.setItem(SIIGO_PAYMENT_TYPES_KEY, JSON.stringify(data.paymentTypes));
      window.localStorage.setItem(SIIGO_DOCUMENT_TYPES_KEY, JSON.stringify(data.documentTypes));
      window.localStorage.setItem(SIIGO_SELLERS_KEY, JSON.stringify(data.sellers));
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
      window.dispatchEvent(new StorageEvent("storage", { key: SIIGO_PRODUCTS_KEY }));
      window.dispatchEvent(new StorageEvent("storage", { key: SIIGO_PAYMENT_TYPES_KEY }));
      window.dispatchEvent(new StorageEvent("storage", { key: SIIGO_DOCUMENT_TYPES_KEY }));
      window.dispatchEvent(new StorageEvent("storage", { key: SIIGO_SELLERS_KEY }));
      setToast("Catalogos sincronizados en vivo");
      setTimeout(() => setToast(null), 2500);
    } catch { setToast("Error de red al sincronizar"); setTimeout(() => setToast(null), 2500); }
    finally { setIsSyncing(false); }
  }, [itemsToReconcile, provetMethods, mapping]);

  const handleDocumentTypeChange = useCallback((id: number | null) => {
    setMapping((p) => ({ ...p, documentTypeId: id }));
    setDirty(true);
  }, []);

  const handleCreditNoteDocumentTypeChange = useCallback((id: number | null) => {
    setMapping((p) => ({ ...p, creditNoteDocumentTypeId: id }));
    setDirty(true);
  }, []);

  const handleSellerChange = useCallback((id: number | null) => {
    setMapping((p) => ({ ...p, sellerId: id }));
    setDirty(true);
  }, []);

  // T9 (9.10): closed lists only — the select's empty option stores `null`.
  const handleFiscalDefaultChange = useCallback((patch: Pick<CatalogMappingState, "defaultCity"> | Pick<CatalogMappingState, "defaultFiscalResponsibility">) => {
    setMapping((p) => ({ ...p, ...patch }));
    setDirty(true);
  }, []);

  return (
    <main className="flex h-screen w-screen flex-col gap-2 overflow-hidden bg-cool-grey p-2">
      <header className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="inline-flex items-center gap-1 rounded-md border border-grid-line bg-pure-white px-2 py-1 text-xs font-semibold text-muted hover:bg-cool-grey"
            aria-label="Volver al panel"
          >
            <ArrowLeft className="h-3 w-3" /> Panel
          </Link>
          <h1 className="text-base font-semibold text-clinical-blue">Mapeo de Catálogo — Provet ↔ Siigo</h1>
        </div>
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 text-xs">
            {loaded && !dirty ? (
              <span className="font-semibold text-status-accepted-text"><CheckCircle2 className="mr-1 inline h-3 w-3" />Guardado</span>
            ) : (
              <span className="font-semibold text-status-draft-text">Pendiente de guardar</span>
            )}
          </span>
          <span className="text-xs text-muted">Modo Sandbox</span>
          <button
            type="button"
            onClick={handleSave}
            disabled={!dirty}
            className="inline-flex items-center gap-1 rounded-md bg-clinical-blue px-2 py-1 text-xs font-semibold text-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Save className="h-3 w-3" /> Guardar
          </button>
          <form action={logoutAction}>
            <button type="submit" className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-xs font-semibold text-muted hover:bg-cool-grey">
              <LogOut className="h-3 w-3" /> Cerrar sesión
            </button>
          </form>
        </div>
      </header>
      <div className="scrollbar-thin flex h-[calc(100vh-64px)] flex-col gap-2 overflow-y-auto">
        {readWarning && (
          <div className="flex items-start gap-2 rounded-md border border-status-draft-border bg-status-draft-bg px-3 py-2 text-xs text-status-draft-text">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              No se pudo confirmar el mapeo más reciente en el servidor (almacenamiento no
              disponible). Se está mostrando la última copia guardada en este dispositivo — puede
              no incluir cambios hechos desde otro equipo. Al guardar, el servidor rechazará el
              cambio si detecta una versión más nueva.
            </span>
          </div>
        )}
        {catalogAvailable === false && (
          <div className="flex items-start gap-2 rounded-md border border-status-draft-border bg-status-draft-bg px-3 py-2 text-xs text-status-draft-text">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              No se pudo cargar el catálogo de Provet. Se muestran solo los ítems que aparecen en
              facturas recientes, más los que ya tenían mapeo guardado. Ningún mapeo guardado se
              pierde, pero los ítems que nunca se han facturado no aparecen hasta que el catálogo
              vuelva a responder.
            </span>
          </div>
        )}
        <div className="rounded-md border border-grid-line bg-pure-white p-3">
          <label className="block text-xs font-semibold text-slate-text">
            Código de ítem de respaldo (Siigo)
          </label>
          <p className="mb-2 text-[11px] text-muted">
            Se usa cuando una consulta llega sin ítems. Debe ser el código EXACTO de un producto/servicio del catálogo sincronizado de Siigo. Se guarda con el mapeo (botón Guardar) y aplica a todos los dispositivos.
          </p>
          <input
            type="text"
            value={fallbackItemCode}
            onChange={(e) => handleFallbackItemCodeChange(e.target.value)}
            placeholder="ej. CONS-GEN-01"
            maxLength={50}
            className="w-full rounded-md border border-grid-line px-2 py-1 text-sm"
          />
        </div>
        <EmissionSettings
          documentTypes={siigoDocumentTypes}
          sellers={siigoSellers}
          documentTypeId={mapping.documentTypeId}
          creditNoteDocumentTypeId={mapping.creditNoteDocumentTypeId}
          sellerId={mapping.sellerId}
          onDocumentTypeChange={handleDocumentTypeChange}
          onCreditNoteDocumentTypeChange={handleCreditNoteDocumentTypeChange}
          onSellerChange={handleSellerChange}
        />
        <div className="rounded-md border border-grid-line bg-pure-white p-3">
          <p className="block text-xs font-semibold text-slate-text">Cliente nuevo en Siigo — valores por defecto</p>
          <p className="mb-2 text-[11px] text-muted">
            Solo se usan cuando el cliente aún no existe en Siigo. La ciudad por defecto se preselecciona si la ciudad de Provet no está en la lista; sin ella, la factura no se emite hasta elegir una. La recepcionista puede cambiar ambas en el formulario.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs text-muted">
              Ciudad por defecto
              <select value={mapping.defaultCity ?? ""} onChange={(e) => handleFiscalDefaultChange({ defaultCity: e.target.value || null })} className="mt-1 w-full rounded-md border border-grid-line px-2 py-1 text-sm text-slate-text">
                <option value="">Sin ciudad por defecto</option>
                {FISCAL_CITIES.map((c) => (<option key={c.key} value={c.key}>{c.label}</option>))}
              </select>
            </label>
            <label className="text-xs text-muted">
              Responsabilidad fiscal por defecto
              <select value={mapping.defaultFiscalResponsibility ?? DEFAULT_FISCAL_RESPONSIBILITY} onChange={(e) => handleFiscalDefaultChange({ defaultFiscalResponsibility: e.target.value })} className="mt-1 w-full rounded-md border border-grid-line px-2 py-1 text-sm text-slate-text">
                {FISCAL_RESPONSIBILITIES.map((r) => (<option key={r.code} value={r.code}>{r.label}</option>))}
              </select>
            </label>
          </div>
        </div>
        <CatalogMapping rows={itemRows} siigoProducts={siigoProducts} onSelect={handleItemSelect} isRefreshing={isSyncing} onSync={handleSyncCatalogs} />
        <PaymentMapping rows={paymentRows} siigoPaymentTypes={siigoPaymentTypes} onSelect={handlePaymentSelect} />
      </div>
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-md border border-status-accepted-border bg-status-accepted-bg px-3 py-2 text-sm font-semibold text-status-accepted-text">
          <CheckCircle2 className="h-4 w-4 shrink-0" />{toast}
        </div>
      )}
    </main>
  );
}