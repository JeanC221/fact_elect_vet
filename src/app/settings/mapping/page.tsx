"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, OctagonAlert, Pencil, Save } from "lucide-react";
import { CatalogMapping } from "@/components/CatalogMapping";
import { PaymentMapping } from "@/components/PaymentMapping";
import {
  buildItemMappingRows,
  buildPaymentMappingRows,
  fallbackCodeOf,
  parseCatalogMapping,
  reconcileKeepingPayments,
  serializeCatalogMapping,
  catalogMappingSchema,
  mergeCatalogWithQueueItems,
  preserveSavedCodes,
  setItemMapping,
  snapshotMapping,
  suggestItemMappings,
  type CatalogMapping as CatalogMappingState,
  type CatalogItemRef,
  type ItemMapping,
  type ItemSuggestion,
  type MergedItemRef,
} from "@/mappers/catalogMapping";
import { PROVET_PAYMENT_METHODS } from "@/mappers/paymentMethods";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { loadCatalog, writeLocalCatalog } from "@/hooks/emissionOptionsStorage";
import { FALLBACK_ITEM_CODE_KEY } from "@/hooks/useEmissionOptions";
import { CATALOG_WARNING_MESSAGES, type CatalogLoad, type CatalogWarning, type ServerCatalog } from "@/mappers/siigoCatalogSnapshot";
import { EmissionSettings } from "@/components/EmissionSettings";
import { DirectEmissionSetting, type DirectEmissionServerState } from "@/components/DirectEmissionSetting";
import { PaymentModeSetting, paymentModeBlocksSave, paymentModeErrorMessage, type PaymentModePatch } from "@/components/PaymentModeSetting";
import type { SiigoPaymentType, SiigoProduct, SiigoDocumentTypeCatalogEntry, SiigoSeller } from "@/schemas/siigo";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { apiRequest } from "@/services/apiClient";
import { DEFAULT_FISCAL_RESPONSIBILITY, FISCAL_CITIES, FISCAL_RESPONSIBILITIES } from "@/mappers/customerFiscalCatalog";
import { conflictNotice, savedStatus } from "@/components/catalogMappingView";
import { withServerScope } from "@/mappers/catalogMappingScope";
import { readRoleCookie, type RoleCookie } from "@/mappers/roleCookie";
import { Alert } from "@/components/ui/Alert";
import { AyudaBoton } from "@/components/AyudaBoton";
import { Button } from "@/components/ui/Button";
import { DesktopOnlyNotice } from "@/components/ui/DesktopOnlyNotice";
import { Field, fieldAria, inputClasses, selectClasses } from "@/components/ui/Field";
import { Toast, ToastRegion, type ToastTone } from "@/components/ui/Toast";

const STORAGE_KEY = "fact_vet.catalogMapping";

// H-17: la lista vive en `@/mappers/paymentMethods`, con su procedencia y su
// test. Estuvo aquí como array literal hasta el 2026-09-22, y por eso nadie
// revisó nunca que ofreciera `Nequi/Daviplata`, que la clínica no acepta.

/** C-10 — suggestions still applied, plus what «Descartar sugerencias» needs to put back. */
interface SuggestionState {
  /** By Provet key; a row the person changed by hand leaves this map. */
  applied: ReadonlyMap<string, ItemSuggestion>;
  /** The saved entry each suggested row had before (`undefined`: none). */
  previous: ReadonlyMap<string, ItemMapping | undefined>;
  review: number;
  touchedBefore: ReadonlySet<string>;
  dirtyBefore: boolean;
}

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

  // Solo para dibujar: el rol «Mapeo» ve solo los ítems. El servidor lo exige de todos modos (`PUT /api/catalog-mapping`).
  const [role, setRole] = useState<RoleCookie | null>(null);
  useEffect(() => setRole(readRoleCookie(document.cookie)), []);
  const isMapper = role === "mapper";
  // Lo último que el servidor confirmó (GET ok); el rol «Mapeo» guarda sus ítems sobre esto y nada más.
  const serverMappingRef = useRef<CatalogMappingState | null>(null);
  const [mapping, setMapping] = useState<CatalogMappingState>(() => ({ items: [], payments: [], version: 0, updatedAt: new Date().toISOString(), documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null }));
  const [dirty, setDirty] = useState(false);
  // Plan D · D5b: `DIRECT_EMISSION_ENABLED` as `/api/consultations` reports it (`meta.directEmission`); anything unconfirmed is not «on».
  const [directServer, setDirectServer] = useState<DirectEmissionServerState>("loading");
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState<{ tone: ToastTone; title: string; text?: string } | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  // P4/A2 T8: refusal of the last save that belongs to the payment-mode field (§2.3), in Spanish.
  const [paymentModeError, setPaymentModeError] = useState<string | null>(null);
  // A-09: lo que la persona tocó desde el último guardado (fila o campo), solo para el contador de la cabecera.
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const touch = useCallback((key: string) => setTouched((t) => new Set(t).add(key)), []);
  // C-10: sugerencias aplicadas sin guardar, y lo necesario para «Descartar sugerencias».
  const [suggestion, setSuggestion] = useState<SuggestionState | null>(null);
  // A-12: aviso fijo cuando otro equipo guardó primero y se descartaron las ediciones de este.
  const [conflict, setConflict] = useState<{ title: string; text: string } | null>(null);

  // 10.11: no mock seed — the saved snapshot is taken from this list, and a
  // fixture code in it would let the server guard accept a code Siigo lacks.
  const [siigoProducts, setSiigoProducts] = useState<SiigoProduct[]>([]);
  const [siigoPaymentTypes, setSiigoPaymentTypes] = useState<SiigoPaymentType[]>([]);
  const [siigoDocumentTypes, setSiigoDocumentTypes] = useState<SiigoDocumentTypeCatalogEntry[]>([]);
  const [siigoSellers, setSiigoSellers] = useState<SiigoSeller[]>([]);
  const [fallbackItemCode, setFallbackItemCode] = useState<string>("");
  const [readWarning, setReadWarning] = useState(false);
  // C-12: the catalog comes from the server; `null` = settled with no warning (or still loading).
  const [catalogWarning, setCatalogWarning] = useState<CatalogWarning | null>(null);
  // One read per page open, shared by the two mount effects below (they race otherwise).
  const catalogLoadRef = useRef<Promise<CatalogLoad> | null>(null);
  const getCatalogLoad = useCallback(() => (catalogLoadRef.current ??= loadCatalog()), []);

  useEffect(() => {
    let cancelled = false;
    void getCatalogLoad().then((c) => {
      if (cancelled) return;
      setSiigoProducts(c.products);
      setSiigoPaymentTypes(c.paymentTypes);
      setSiigoDocumentTypes(c.documentTypes);
      setSiigoSellers(c.sellers);
      setCatalogWarning(c.warning);
    });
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
          serverMappingRef.current = serverMapping;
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
    return () => { cancelled = true; };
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
          apiRequest<{ rows?: ConsultationQueueRow[]; meta?: { directEmission?: boolean } }>("/api/consultations"),
          apiRequest<{ items?: CatalogItemRef[] }>("/api/provet-catalog"),
        ]);
        if (cancelled) return;
        setDirectServer(queueRes.status === "fulfilled" && queueRes.value.ok ? (queueRes.value.data?.meta?.directEmission === true ? "on" : "off") : "unknown");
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
        const { products: currentProducts, paymentTypes: currentPaymentTypes, documentTypes: currentDocumentTypes, sellers: currentSellers } = await getCatalogLoad();
        if (cancelled) return;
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
            setMapping((m) => reconcileKeepingPayments({ ...parsed, payments: m.payments }, toReconcile, currentProducts, provetMethods, currentPaymentTypes, currentDocumentTypes, currentSellers));
          } catch { /* corrupt blob → keep current */ }
        }
      } catch {
        /* unexpected error → item list stays empty; user can still sync catalogs */
        if (!cancelled) setCatalogAvailable((v) => v ?? false);
      }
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
    touch(`item:${provetCode}`);
    // C-10: a row the person picked by hand is no longer a suggestion, and
    // «Descartar sugerencias» must not undo it.
    setSuggestion((s) => {
      if (!s?.applied.has(provetCode)) return s;
      const applied = new Map(s.applied);
      applied.delete(provetCode);
      return { ...s, applied };
    });
  }, [touch]);

  /** C-10 — applies only unequivocal matches, as unsaved changes. Nothing is written until «Guardar». */
  const handleSuggest = useCallback(() => {
    const { suggestions, review } = suggestItemMappings(itemRows, siigoProducts);
    const applied = new Map(suggestions.map((sg) => [sg.provetCode, sg]));
    const previous = new Map(suggestions.map((sg) => [sg.provetCode, mapping.items.find((m) => m.provetCode === sg.provetCode)]));
    setSuggestion({ applied, previous, review, touchedBefore: touched, dirtyBefore: dirty });
    if (suggestions.length === 0) return;
    setMapping((p) => ({ ...p, items: suggestions.reduce((items, sg) => setItemMapping(items, sg.provetCode, sg.siigoProductId), p.items) }));
    setTouched((t) => {
      const next = new Set(t);
      for (const sg of suggestions) next.add(`item:${sg.provetCode}`);
      return next;
    });
    setDirty(true);
  }, [itemRows, siigoProducts, mapping.items, touched, dirty]);

  /** C-10 — puts back what each still-suggested row held before; rows changed by hand since are kept. */
  const handleDiscardSuggestions = useCallback(() => {
    if (!suggestion) return;
    const { applied, previous, touchedBefore, dirtyBefore } = suggestion;
    setMapping((p) => ({
      ...p,
      items: p.items.flatMap((m) => {
        const sg = applied.get(m.provetCode);
        if (!sg || m.siigoProductId !== sg.siigoProductId) return [m];
        const before = previous.get(m.provetCode);
        return before ? [before] : [];
      }),
    }));
    const nextTouched = new Set(touched);
    for (const code of applied.keys()) if (!touchedBefore.has(`item:${code}`)) nextTouched.delete(`item:${code}`);
    setTouched(nextTouched);
    if (!dirtyBefore && nextTouched.size === 0) setDirty(false);
    setSuggestion(null);
  }, [suggestion, touched]);

  const handlePaymentSelect = useCallback((provetMethod: string, siigoPaymentTypeId: number | null) => {
    setMapping((p) => ({ ...p, payments: p.payments.map((m) => m.provetMethod === provetMethod ? { ...m, siigoPaymentTypeId } : m) }));
    setDirty(true);
    touch(`payment:${provetMethod}`);
  }, [touch]);

  // 10.11: part of the mapping now — takes effect on "Guardar", for every device.
  const handleFallbackItemCodeChange = useCallback((value: string) => {
    setFallbackItemCode(value);
    setDirty(true);
    touch("fallback");
  }, [touch]);

  const handleSave = useCallback(async () => {
    if (isSaving) return;
    setIsSaving(true);
    setPaymentModeError(null);
    // 10.11: every mapped item is saved with its product's code and taxes —
    // the server checks the invoice payload against this snapshot (10.12).
    let next = snapshotMapping({ ...mapping, updatedAt: new Date().toISOString() }, siigoProducts, fallbackItemCode);
    if (isMapper) {
      const confirmed = serverMappingRef.current;
      if (!confirmed) {
        setToast({ tone: "err", title: "No se guardó el catálogo.", text: "No se pudo confirmar el catálogo guardado en el servidor. Recargue la página y vuelva a intentarlo." });
        setIsSaving(false);
        return;
      }
      next = withServerScope(next, confirmed);
    }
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
          setSuggestion(null);
          setConflict(conflictNotice(touched.size));
          setTouched(new Set());
          setToast(null);
          // The fallback field is separate state: without this, a retry would
          // write back this device's stale value over the other device's.
          const current = fallbackCodeOf(data.current);
          if (current !== undefined) setFallbackItemCode(current ?? "");
        }
        if (status === 409 && data?.current) return;
        setPaymentModeError(paymentModeErrorMessage(data?.error?.code, data?.error?.message));
        setToast({
          tone: "err",
          title: "No se guardó el catálogo.",
          text: data?.error?.message ?? "El servidor no pudo guardarlo. Sus cambios siguen en pantalla: intente «Guardar» de nuevo.",
        });
        return;
      }
      const saved = data as CatalogMappingState;
      window.localStorage.setItem(STORAGE_KEY, serializeCatalogMapping(saved));
      // Migrated: the legacy key would otherwise outlive a fallback cleared here.
      window.localStorage.removeItem(FALLBACK_ITEM_CODE_KEY);
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
      window.dispatchEvent(new StorageEvent("storage", { key: FALLBACK_ITEM_CODE_KEY }));
      setFallbackItemCode(fallbackCodeOf(saved) ?? "");
      setMapping(saved); setDirty(false); setTouched(new Set()); setConflict(null); setSuggestion(null);
      setToast({ tone: "ok", title: "Catálogo guardado", text: "Ya vale para todos los puestos." });
    } catch {
      setToast({ tone: "err", title: "No se guardó el catálogo.", text: "No hay conexión con el servidor. Sus cambios siguen en pantalla: intente «Guardar» de nuevo." });
    } finally {
      setIsSaving(false);
    }
  }, [mapping, siigoProducts, fallbackItemCode, isSaving, touched, isMapper]);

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
      const { ok, data } = await apiRequest<Partial<ServerCatalog> & { error?: { message?: string } }>("/api/catalogs/sync", {
        method: "POST",
        body: "{}",
      });
      if (!ok || !data?.paymentTypes || !data?.products || !data?.documentTypes || !data?.sellers) {
        setToast({ tone: "err", title: "No se sincronizaron los catálogos.", text: data?.error?.message ?? "Siigo no respondió bien. Intente de nuevo en un minuto." });
        return;
      }
      const next = reconcileKeepingPayments(mapping, itemsToReconcile(mapping.items), data.products, provetMethods, data.paymentTypes, data.documentTypes, data.sellers);
      setMapping(next);
      setDirty(true);
      // C-10: the reconciled mapping is a change of its own; discarding the
      // suggestions afterwards must not report it as saved.
      setSuggestion((sg) => sg && { ...sg, dirtyBefore: true });
      setSiigoProducts(data.products);
      setSiigoPaymentTypes(data.paymentTypes);
      setSiigoDocumentTypes(data.documentTypes);
      setSiigoSellers(data.sellers);
      setCatalogWarning(null);
      // The server already holds this catalog (the route answers 503 otherwise); the local copy is only the stand-in.
      const synced = { products: data.products, paymentTypes: data.paymentTypes, documentTypes: data.documentTypes, sellers: data.sellers };
      writeLocalCatalog(synced, data.version ?? null);
      // The mount effects share `catalogLoadRef`; one that resumes after this sync must see THIS catalog, not the one
      // read when the page opened (it would revert the products and the reconciliation just done).
      catalogLoadRef.current = Promise.resolve({ ...synced, source: "server", version: data.version ?? null, syncedAt: data.syncedAt ?? null, warning: null });
      window.localStorage.setItem(STORAGE_KEY, serializeCatalogMapping(next));
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
      setToast({ tone: "ok", title: "Catálogos sincronizados", text: "Ya los ven todos los puestos. Revise las filas y pulse «Guardar» para conservar los cambios del mapeo." });
    } catch {
      setToast({ tone: "err", title: "No se sincronizaron los catálogos.", text: "No hay conexión con el servidor. Intente de nuevo." });
    }
    finally { setIsSyncing(false); }
  }, [itemsToReconcile, provetMethods, mapping]);

  const handleDocumentTypeChange = useCallback((id: number | null) => {
    setMapping((p) => ({ ...p, documentTypeId: id }));
    setDirty(true);
    touch("documentType");
  }, [touch]);

  const handleCreditNoteDocumentTypeChange = useCallback((id: number | null) => {
    setMapping((p) => ({ ...p, creditNoteDocumentTypeId: id }));
    setDirty(true);
    touch("creditNoteDocumentType");
  }, [touch]);

  const handleSellerChange = useCallback((id: number | null) => {
    setMapping((p) => ({ ...p, sellerId: id }));
    setDirty(true);
    touch("seller");
  }, [touch]);

  // T9 (9.10): closed lists only — the select's empty option stores `null`.
  const handleFiscalDefaultChange = useCallback((patch: Pick<CatalogMappingState, "defaultCity"> | Pick<CatalogMappingState, "defaultFiscalResponsibility">) => {
    setMapping((p) => ({ ...p, ...patch }));
    setDirty(true);
    touch(`fiscal:${Object.keys(patch)[0]}`);
  }, [touch]);

  // P4/A2 T8: closed choice; `contado` keeps the saved credit form (the server keeps it too).
  const handlePaymentModeChange = useCallback((patch: PaymentModePatch) => {
    setMapping((p) => ({ ...p, ...patch }));
    setPaymentModeError(null);
    setDirty(true);
    touch("paymentMode");
  }, [touch]);
  // Plan D · D5b (§2.2): the admin switch; it travels with the mapping and is saved by «Guardar».
  const handleDirectEmissionChange = useCallback((enabled: boolean) => {
    setMapping((p) => ({ ...p, directEmissionEnabled: enabled }));
    setDirty(true);
    touch("directEmission");
  }, [touch]);
  // El rol «Mapeo» no cambia el modo de pago: su guardado nunca lo espera.
  const saveBlocked = !isMapper && paymentModeBlocksSave(mapping.invoicePaymentMode, mapping.creditPaymentTypeId, siigoPaymentTypes);

  const status = savedStatus({ loaded, isSaving, dirty, changes: touched.size });
  // CA-02: recargar, cerrar o salir por el menú con cambios sin guardar pide confirmar.
  useUnsavedChangesGuard(dirty && !isSaving, Math.max(touched.size, 1));
  const statusStyle = { loading: "text-muted", saving: "text-muted", dirty: "text-status-draft-text", saved: "text-status-accepted-text" }[status.kind];
  const StatusIcon = { loading: Loader2, saving: Loader2, dirty: Pencil, saved: CheckCircle2 }[status.kind];

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden p-2 max-sm:p-0">
      {/* T16 (R-08): bajo 640 px solo el aviso (el catálogo se edita desde un computador o una tablet). */}
      <div className="flex min-h-0 flex-1 flex-col sm:hidden">
        <div className="flex flex-1 items-start justify-center overflow-y-auto p-4">
          <DesktopOnlyNotice title="El catálogo se edita desde un computador">
            Aquí se conecta cada ítem y forma de pago de Provet con Siigo. Un error afecta las facturas que se emiten. Ábralo en un computador o en una tablet.
          </DesktopOnlyNotice>
        </div>
      </div>
      <header className="flex items-center gap-3 px-1 max-sm:hidden">
        <h1 className="text-lg font-semibold text-slate-text">Catálogo: Provet → Siigo</h1>
        <span className="flex-1" />
        <AyudaBoton pantalla="catalogo" />
        <span role="status" className={`inline-flex items-center gap-1 text-[13px] font-semibold ${statusStyle}`}>
          <StatusIcon className={`h-3.5 w-3.5 ${status.kind === "loading" || status.kind === "saving" ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
          {status.label}
        </span>
        <Button variant="primary" size="sm" onClick={handleSave} disabled={!dirty || isSaving || saveBlocked}>
          {isSaving ? <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" /> : <Save className="h-3.5 w-3.5" aria-hidden="true" />}
          {isSaving ? "Guardando…" : "Guardar"}
        </Button>
      </header>
      <div className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto max-sm:hidden">
        {conflict && (
          <Alert tone="warn" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title={conflict.title} onDismiss={() => setConflict(null)}>
            {conflict.text}
          </Alert>
        )}
        {readWarning && (
          <Alert tone="warn" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="No se pudo confirmar el catálogo guardado en el servidor">
            Se muestra la última copia guardada en este equipo; puede no incluir cambios hechos desde otro equipo. Al guardar, el servidor rechazará el cambio si hay una versión más nueva.
          </Alert>
        )}
        {catalogWarning && (
          <Alert tone="warn" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Catálogo de Siigo sin confirmar en el servidor">
            {CATALOG_WARNING_MESSAGES[catalogWarning]}
          </Alert>
        )}
        {catalogAvailable === false && (
          <Alert tone="warn" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="No se pudo cargar el catálogo de Provet">
            Se muestran solo los ítems de facturas recientes y los que ya estaban conectados. No se pierde ninguna conexión guardada, pero los ítems que nunca se han facturado no aparecen hasta que Provet responda.
          </Alert>
        )}
        <div className="space-y-1 rounded-md border border-grid-line bg-pure-white p-4">
          <Field
            id="fallback-item-code"
            label="Código de respaldo en Siigo"
            help="Se usa cuando una consulta llega de Provet sin ítems. Escriba el código tal como aparece en el catálogo de Siigo. Se guarda con «Guardar» y aplica a todos los puestos."
          >
            <input
              id="fallback-item-code"
              type="text"
              value={fallbackItemCode}
              onChange={(e) => handleFallbackItemCodeChange(e.target.value)}
              placeholder="ej. CONS-GEN-01"
              maxLength={50}
              className={`${inputClasses()} max-w-[320px]`}
              {...fieldAria("fallback-item-code", undefined, true)}
            />
          </Field>
        </div>
        {role === "admin" && (
          <>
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
            <PaymentModeSetting
              mode={mapping.invoicePaymentMode}
              creditPaymentTypeId={mapping.creditPaymentTypeId}
              paymentTypes={siigoPaymentTypes}
              onChange={handlePaymentModeChange}
              error={paymentModeError}
            />
            <DirectEmissionSetting enabled={mapping.directEmissionEnabled} server={directServer} onChange={handleDirectEmissionChange} />
            <section className="rounded-md border border-grid-line bg-pure-white p-4">
              <h2 className="text-base font-semibold text-slate-text">Cliente nuevo en Siigo: valores por defecto</h2>
              <p className="mb-3 mt-1 text-xs text-muted">
                Solo se usan si el cliente todavía no existe en Siigo. Recepción puede cambiarlos al facturar.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Field id="default-city" label="Ciudad por defecto" help="Se preselecciona si la ciudad de Provet no está en la lista. Sin ciudad por defecto, la factura no se emite hasta elegir una.">
                  <select id="default-city" value={mapping.defaultCity ?? ""} onChange={(e) => handleFiscalDefaultChange({ defaultCity: e.target.value || null })} className={selectClasses()} {...fieldAria("default-city", undefined, true)}>
                    <option value="">Sin ciudad por defecto</option>
                    {FISCAL_CITIES.map((c) => (<option key={c.key} value={c.key}>{c.label}</option>))}
                  </select>
                </Field>
                <Field id="default-fiscal" label="Responsabilidad fiscal por defecto">
                  <select id="default-fiscal" value={mapping.defaultFiscalResponsibility ?? DEFAULT_FISCAL_RESPONSIBILITY} onChange={(e) => handleFiscalDefaultChange({ defaultFiscalResponsibility: e.target.value })} className={selectClasses()}>
                    {FISCAL_RESPONSIBILITIES.map((r) => (<option key={r.code} value={r.code}>{r.label}</option>))}
                  </select>
                </Field>
              </div>
            </section>
          </>
        )}
        <CatalogMapping
          rows={itemRows}
          siigoProducts={siigoProducts}
          onSelect={handleItemSelect}
          isRefreshing={isSyncing}
          onSync={isMapper ? undefined : handleSyncCatalogs}
          loading={catalogAvailable === null}
          suggestions={suggestion?.applied}
          suggestionReview={suggestion?.review}
          onSuggest={handleSuggest}
          onDiscardSuggestions={handleDiscardSuggestions}
        />
        {role === "admin" && <PaymentMapping rows={paymentRows} siigoPaymentTypes={siigoPaymentTypes} onSelect={handlePaymentSelect} disabled={siigoPaymentTypes.length === 0} />}
      </div>
      {toast && (
        <ToastRegion>
          <Toast
            tone={toast.tone}
            icon={toast.tone === "ok"
              ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              : <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title={toast.title}
            onDismiss={dismissToast}
          >
            {toast.text}
          </Toast>
        </ToastRegion>
      )}
    </div>
  );
}
