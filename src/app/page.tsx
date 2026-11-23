"use client";

import { awaitingLiveVerdict } from "@/mappers/queueAwaitingVerdict";
import { readRoleCookie } from "@/mappers/roleCookie";
import { syncedToastText } from "@/mappers/uxOrtografia";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { NavBar } from "@/components/NavBar";
import { ConsultationQueue } from "@/components/ConsultationQueue";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { InvoiceHistory, isCreditNoteKind } from "@/components/InvoiceHistory";
import { InvoiceSnapshotDrawer } from "@/components/InvoiceSnapshotDrawer";
import { CreditNoteModal } from "@/components/CreditNoteModal";
import { queueRowKind } from "@/components/QueueCells";
import { CreditNoteQueuePanel, type CreditNoteRowContext } from "@/components/CreditNoteQueuePanel";
import { CreditNoteOutsideDialog } from "@/components/CreditNoteOutsideDialog";
import { useCreditNoteOutsideMark } from "@/hooks/useCreditNoteOutsideMark";
import { PartialCreditNoteDrawer } from "@/components/PartialCreditNoteDrawer";
import { buildPartialPayloadFromQueueItem, parseCreditNoteQueueResponse, type CreditNoteQueueResponse } from "@/mappers/creditNoteQueueView";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { buildQuickEditDetailFromQueueRow, type QuickEditFormValues } from "@/mappers/consultationQueue";
import type { CustomerRefInput } from "@/mappers/customerRef";
import {
  buildInvoiceHistory,
  buildAnnulmentHistory,
  annulmentToastMessage,
  parseHistoryResult,
  historyNotPersistedMessage,
  type InvoiceHistoryRow,
} from "@/mappers/invoiceHistory";
import { type AnnulmentReason } from "@/mappers/creditNote";
import { generateIdempotencyKey, SiigoApiError } from "@/services/siigoApi";
import { findUnmappedItems, type UnmappedItem } from "@/mappers/provetToSiigo";
import {
  translateSiigoError,
  retryWithBackoff,
  SERVER_RETRIED_CODES,
  EMISSION_OUTCOME_UNKNOWN_MESSAGE,
  failureError,
  sendOrLost,
  showsOutcomeUnknownText,
  lostResponseError,
  isClaimConflict,
  CREDIT_NOTE_RESPONSE_LOST_CODE,
  type TranslatedError,
  type QuickAction,
} from "@/services/errorTranslator";
import { saveBlob } from "@/services/browserDownload";
import { apiRequest, notifySessionExpired, onSessionExpired } from "@/services/apiClient";
import { downloadFailureHint } from "@/mappers/downloadFailure";
import { annulmentToastTone } from "@/components/toastTones";
import { Toast, ToastRegion, type ToastTone } from "@/components/ui/Toast";
import { SessionExpiredDialog } from "@/components/SessionExpiredDialog";
import { ExternalInvoiceMatchDialog } from "@/components/ExternalInvoiceMatchDialog";
import { annulmentErrorView, partialCreditNoteErrorView, type CreditNoteErrorView } from "@/components/creditNoteErrorView";
import { creditNoteModeNote } from "@/mappers/emissionModeCopy";
import { ErrorBanner } from "@/components/ErrorBanner";
import { useEmissionOptions, readCreditNoteDocumentTypeId } from "@/hooks/useEmissionOptions";
import { resolvePollMs, useConsultationQueue } from "@/hooks/useConsultationQueue";
import { isConnectionNotice } from "@/hooks/queueConnectionNotice";
import { useInvoiceHistoryPage } from "@/hooks/useInvoiceHistoryPage";
import { loadOriginalInvoiceEntries } from "@/mappers/invoiceHistoryPage";
import { useEditLock } from "@/hooks/useEditLock";
import { useInvoiceEmission } from "@/hooks/useInvoiceEmission";
import { useQueueStatePoll } from "@/hooks/useQueueStatePoll";
import { useIsReadOnlyViewport } from "@/hooks/useIsReadOnlyViewport";
import { partitionQueueRows } from "@/mappers/queueStateWire";
import { rowEmitReadiness, type EmitReadiness } from "@/mappers/quickEmitReadiness";
import { IDLE, stepDirectConfirm, type DirectConfirmAction, type DirectConfirmState } from "@/mappers/directConfirmState";
import type { QueueDirect, RowFocus } from "@/components/QueueRowActions";
import { siigoDocLabel } from "@/mappers/siigoDocLabel";

type Tab = "queue" | "history" | "creditNotes";

const TABS: { id: Tab; label: string }[] = [{ id: "queue", label: "Por facturar" }, { id: "history", label: "Historial" }, { id: "creditNotes", label: "Notas crédito" }];

function ToastIcon({ tone }: { tone: ToastTone }) {
  const cls = "mt-0.5 h-4 w-4 shrink-0";
  if (tone === "ok") return <CheckCircle2 className={cls} aria-hidden="true" />;
  if (tone === "info") return <Info className={cls} aria-hidden="true" />;
  if (tone === "warn") return <AlertTriangle className={cls} aria-hidden="true" />;
  return <OctagonAlert className={cls} aria-hidden="true" />;
}

export default function HomePage() {
  const { rows, isInitialLoading, isRefreshing, fetchError: queueFetchError, lastOkAt, syncWindowDays, queueStateStatus, siigoIndex, verifiedInvoicedIds, verifiedPollSeq, directEmission, mergeQueueState, clearFetchError, handleRefresh } = useConsultationQueue();
  const [tab, setTab] = useState<Tab>("queue");
  // T16 (Q2/Q3): en un celular la app solo consulta — sin emitir, anular ni notas crédito, y sin la pestaña Notas crédito.
  const readOnly = useIsReadOnlyViewport();
  useEffect(() => { if (readOnly && tab === "creditNotes") setTab("queue"); }, [readOnly, tab]);
  // T15 (15.3): the three tabs share route `/`, so only the client can name the browser tab (the root `title.template` does not apply to its own segment).
  useEffect(() => {
    const label = tab === "history" ? "Historial" : tab === "creditNotes" ? "Notas crédito" : "Por facturar";
    document.title = `${label} · Facturación 38 Plus`;
  }, [tab]);
  // E-04: UI-only hint from the client-readable `vet_role` cookie (proxy.ts enforces the real guard).
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => setIsAdmin(readRoleCookie(document.cookie) === "admin"), []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Plan D · D6 (§5): the field the queue's grey note pointed at; only for the drawer opened from it.
  const [drawerFocus, setDrawerFocus] = useState<RowFocus | undefined>(undefined);
  const openDrawer = useCallback((id: string, focus?: RowFocus) => { setDrawerFocus(focus); setSelectedId(id); }, []);
  // T5 soft lock: advisory warning only, never gates emission (editLockStore is not imported by any fiscal route).
  const editLock = useEditLock(selectedId);
  const [toast, setToast] = useState<{ tone: ToastTone; title: string; detail?: string } | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  useEffect(() => onSessionExpired(() => setSessionExpired(true)), []);
  // Task 4.5 — Siigo accepted the document but the server could not record it.
  // Not a timed toast: it stays until dismissed (the user must not re-emit).
  const [historyWarning, setHistoryWarning] = useState<TranslatedError | null>(null);
  const [annulTarget, setAnnulTarget] = useState<InvoiceHistoryRow | null>(null);
  const [snapshotTarget, setSnapshotTarget] = useState<InvoiceHistoryRow | null>(null);
  const [isAnnulling, setIsAnnulling] = useState(false);
  const [annulError, setAnnulError] = useState<CreditNoteErrorView | null>(null);
  const [annulRetryAttempt, setAnnulRetryAttempt] = useState(0);
  const [busyDownload, setBusyDownload] = useState<{ invoiceId: string; format: "pdf" | "xml" } | null>(null);
  const [isRetryingMode, setIsRetryingMode] = useState(false);
  const options = useEmissionOptions();
  // Plan D · D3 — the emission's state and its one send path (`submitEmission`), shared by the drawer and the direct button.
  const emission = useInvoiceEmission({
    // The callbacks are declared further down; they run only after a send, never during render.
    settings: options, verifiedPollSeq, showToast: (...a) => showToast(...a), reloadHistory: () => reloadHistory(), reloadCreditNotes: () => loadCreditNoteQueue(),
    refreshQueue: () => handleRefresh(), warnHistoryNotPersisted: (label) => warnHistoryNotPersisted(label), onDone: (id) => setSelectedId((cur) => (cur === id ? null : cur)),
  });
  const { isSubmitting, retryAttempt, error: translatedError, externalMatch, emissionHolds, submit: submitInvoice, reset: resetEmission, clearError: clearEmissionError, clearExternalMatch } = emission;
  // Task 13.13 — one server page, not the whole table; polling pauses while a document is being issued or annulled.
  const historyPage = useInvoiceHistoryPage({ paused: isSubmitting || isAnnulling });
  const history = historyPage.entries;
  // C-19 — partial credit-note queue.
  const [cnQueue, setCnQueue] = useState<CreditNoteQueueResponse | null>(null);
  const [cnLoading, setCnLoading] = useState(true);
  const [cnLoadError, setCnLoadError] = useState<string | null>(null);
  const [cnLoadedAt, setCnLoadedAt] = useState<number | null>(null);
  const [cnTarget, setCnTarget] = useState<CreditNoteQueueItem | null>(null);
  const [cnSubmitting, setCnSubmitting] = useState(false);
  const [cnError, setCnError] = useState<CreditNoteErrorView | null>(null);

  // Loaded on mount, after every emission and on demand — NOT polled: each
  // load reads Provet's whole /invoice/ table, and H-15 (rate limiting) is
  // still open.
  const loadCreditNoteQueue = useCallback(async () => {
    setCnLoading(true);
    setCnLoadError(null);
    try {
      const { ok, data } = await apiRequest<{ error?: { message?: string } }>("/api/credit-note-queue", { cache: "no-store" });
      if (!ok) {
        setCnQueue(null);
        setCnLoadError(data?.error?.message ?? "No se pudieron consultar las notas crédito pendientes. La lista puede no estar completa.");
        return;
      }
      const parsed = parseCreditNoteQueueResponse(data);
      if (!parsed) {
        setCnQueue(null);
        setCnLoadError("Respuesta inesperada al consultar las notas crédito pendientes.");
        return;
      }
      setCnQueue(parsed);
      setCnLoadedAt(Date.now());
    } catch {
      setCnQueue(null);
      setCnLoadError("Error de red al consultar las notas crédito pendientes.");
    } finally {
      setCnLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCreditNoteQueue();
  }, [loadCreditNoteQueue]);

  // Task 4.5 / 13.13 — the server writes the history (4.3/4.4); after a write the
  // current page is read again instead of mirroring rows into local state.
  const reloadHistory = historyPage.reload;

  const warnHistoryNotPersisted = useCallback((documentLabel: string) => {
    setHistoryWarning({ code: "history_not_persisted", message: historyNotPersistedMessage(documentLabel), severity: "warning", quickAction: "none", retryable: false });
  }, []);

  const selectedRow = useMemo(() => (selectedId ? rows.find((r) => r.id === selectedId) ?? null : null), [selectedId, rows]);
  // H-13 — the invoice the partial credit note affects, by its number, when it is in the loaded history page (no extra request).
  const cnOriginal = useMemo(() => {
    const id = cnTarget?.siigoInvoiceId;
    const entry = id ? history.find((e) => e.invoiceId === id) : undefined;
    return entry ? buildInvoiceHistory([entry], rows)[0] ?? null : null;
  }, [cnTarget, history, rows]);
  // H-11 — client, patient and invoice number of each pending credit note, from what is already loaded.
  const cnHistoryRows = useMemo(() => buildInvoiceHistory(history, rows), [history, rows]);
  const cnRowContext = useCallback((item: CreditNoteQueueItem): CreditNoteRowContext => {
    const inv = item.siigoInvoiceId ? cnHistoryRows.find((r) => r.invoiceId === item.siigoInvoiceId) : undefined;
    const row = rows.find((r) => r.id === (item.documentKey ?? item.consultationId));
    return { client: inv?.clientName ?? row?.clientName, patient: inv?.patientName ?? row?.patientName, invoiceNumber: inv?.invoiceNumber };
  }, [cnHistoryRows, rows]);
  const handleCnGoToInvoice = useCallback((item: CreditNoteQueueItem) => {
    historyPage.setStatus("All");
    historyPage.setSearch(cnRowContext(item).invoiceNumber ?? item.siigoInvoiceId ?? "");
    setTab("history");
  }, [historyPage, cnRowContext]);
  // V8.6 — the invoice kind comes from the live queue row; without it the dialog claims none.
  const annulKind = useMemo(() => { const r = annulTarget ? rows.find((x) => x.id === annulTarget.consultationId) : undefined; return r ? queueRowKind(r) : null; }, [annulTarget, rows]);
  const cnQueueClient = useMemo(() => (cnTarget ? rows.find((r) => r.id === (cnTarget.documentKey ?? cnTarget.consultationId)) ?? null : null), [cnTarget, rows]);
  const selectedDetail = useMemo(
    () => (selectedRow ? buildQuickEditDetailFromQueueRow(selectedRow, options.mapping) : null),
    [selectedRow, options.mapping],
  );

  // 10.10 — the lines the mapper would refuse (UnmappedItemError), shown in the drawer before submit.
  const { mapping, siigoProducts, fallbackItemCode } = options;
  const unmappedItems = useMemo(
    // A line-less $0 consultation is EmptyConsultationError's case: no mapping fixes it.
    () => (selectedDetail && (selectedDetail.items.length > 0 || selectedDetail.total > 0)
      ? findUnmappedItems(selectedDetail.items, { mapping, siigoProducts, fallbackItemCode })
      : []),
    [selectedDetail, mapping, siigoProducts, fallbackItemCode],
  );

  // H-10: every toast declares its tone. Success/info close by themselves (5 s, inside `Toast`); warn/err wait for the user.
  const showToast = useCallback((title: string, tone: ToastTone = "ok", detail?: string) => setToast({ tone, title, detail }), []);
  const dismissToast = useCallback(() => setToast(null), []);
  // «Ya la hice en Siigo»: the row leaves the credit-note queue only after the server confirmed the mark, then the queue is read again.
  const outsideMark = useCreditNoteOutsideMark({ reload: () => void loadCreditNoteQueue(), showToast });
  // L-10: tras cambiar la contraseña, /settings/password redirige a «/?aviso=clave»; se muestra una vez y se limpia la URL.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("aviso") !== "clave") return;
    window.history.replaceState(null, "", window.location.pathname);
    showToast("Contraseña cambiada.", "ok", "Se cerraron sus sesiones en otros equipos. Esta sigue abierta.");
  }, [showToast]);

  // Wrap the hook's refresh so a manual sync surfaces a success toast (fetch
  // logic, persistence & fallback live in useConsultationQueue).
  const handleRefreshConsultations = useCallback(async () => {
    const r = await handleRefresh();
    if (r.ok) showToast(syncedToastText(r.count), "ok");
  }, [handleRefresh, showToast]);

  // `isRefreshing` is deliberately NOT here. The poll (every 20 s) and the manual refresh both set it, and with
  // production data a refresh takes seconds, so every «Facturar» button went grey on each tick. It protected
  // nothing: `rows` keep the previous list until the answer lands (so the button opens the same data it would
  // open one second earlier), and emission is guarded on the server (claim, Provet total, finalized invoice).
  const disableActions = isInitialLoading || isSubmitting;
  const awaitingVerdict = awaitingLiveVerdict({ status: queueStateStatus, isRefreshing, rowCount: rows.length });
  // Invoice emission is gated on options.gate.canEmit, which requires the server
  // to have confirmed the mode in this session (or a cached `production`, whose
  // failure mode is a loud Siigo rejection rather than an unstamped invoice).
  // The gate is passed into QuickEditDrawer so the button is actually disabled.
  const handleRetryMode = useCallback(async () => {
    setIsRetryingMode(true);
    try { await options.refreshMode(); } finally { setIsRetryingMode(false); }
  }, [options]);
  const displayError = translatedError ?? queueFetchError;
  const handleDismissError = useCallback(() => { clearEmissionError(); clearFetchError(); }, [clearEmissionError, clearFetchError]);
  // Task 13.12 — fallback filter: the last verified FACTURADO set ∪ the loaded
  // history, so it no longer needs the whole history (13.13 loads one page).
  const invoicedConsultationIds = useMemo(
    () => new Set([...verifiedInvoicedIds, ...history.map((e) => e.consultationId)]),
    [verifiedInvoicedIds, history],
  );
  // Task 5.7 — the server's per-row state decides what is listed; the fallback
  // filter only applies when that state could not be verified (B10).
  const queueView = useMemo(
    () => partitionQueueRows(rows, queueStateStatus, invoicedConsultationIds, verifiedInvoicedIds),
    [rows, queueStateStatus, invoicedConsultationIds, verifiedInvoicedIds],
  );
  // M.6b — light poll: 5 s for the open row, 10 s for the listed rows (the Provet poll stays at 20 s).
  const listedIds = useMemo(() => queueView.rows.map((r) => r.id), [queueView.rows]);
  // Queue mark «Falta mapear»: the same check as the drawer, per row (pure, no calls). Silent until the Siigo catalog is
  // loaded: with an empty catalog every line would read «sin mapear» and the mark would lie.
  // Plan D · D6: the lists themselves feed the direct reading too (one `findUnmappedItems` per row).
  const unmappedLists = useMemo(() => {
    const out = new Map<string, UnmappedItem[]>();
    for (const row of queueView.rows) if (row.items.length > 0 || row.total > 0) out.set(row.id, findUnmappedItems(row.items, { mapping, siigoProducts, fallbackItemCode }));
    return out;
  }, [queueView.rows, mapping, siigoProducts, fallbackItemCode]);
  const unmappedByRow = useMemo(() => {
    const out = new Map<string, number>();
    if (siigoProducts.length === 0) return out;
    for (const [id, list] of unmappedLists) if (list.length > 0) out.set(id, list.length);
    return out;
  }, [unmappedLists, siigoProducts]);

  useQueueStatePoll({ openId: selectedId, pageIds: listedIds, pageEnabled: tab === "queue", onStates: mergeQueueState, onFullRefresh: () => void handleRefresh() });

  // ── Plan D · D6 — «Facturar directo» (`docs/PLAN_FACTURAR_DIRECTO.md` §2–§6) ──
  // On only with both switches: Vercel's variable (meta.directEmission) and Ajustes → Mapeo. Off = the queue of before.
  const directOn = directEmission && mapping?.directEmissionEnabled === true;
  // E-08 / §6: a DIAN rejection of this tab is held locally (D9) until the queue drops the row, even after the drawer closes.
  const [rejectedHolds, setRejectedHolds] = useState<ReadonlyMap<string, TranslatedError>>(() => new Map());
  // A row just emitted from here stays listed until the refresh lands: no second «Facturar» on it meanwhile (D25, silent).
  const [justEmitted, setJustEmitted] = useState<string | null>(null);
  // One reading per listed row, from the drawer's own rule (D1). The same inputs the drawer gets (§2.1).
  const readings = useMemo(() => {
    const out = new Map<string, EmitReadiness>();
    if (!directOn) return out;
    for (const row of queueView.rows) {
      out.set(row.id, rowEmitReadiness(row, {
        gate: options.gate, fallbackItemCode, unmappedItems: unmappedLists.get(row.id) ?? [], isSubmitting: row.id === justEmitted, documentTypeId: options.documentTypeId, sellerId: options.sellerId,
        defaultCity: mapping?.defaultCity, defaultFiscalResponsibility: mapping?.defaultFiscalResponsibility, paymentMode: mapping?.invoicePaymentMode,
        viewOnly: readOnly, emissionBlocked: emissionHolds.has(row.id), rejected: rejectedHolds.has(row.id), customerIdOnly: options.customerIdOnly === true,
      }));
    }
    return out;
  }, [directOn, queueView.rows, unmappedLists, justEmitted, mapping, fallbackItemCode, options.customerIdOnly, options.gate, options.documentTypeId, options.sellerId, readOnly, emissionHolds, rejectedHolds]);
  // §4.1: one confirmation per tab. The ref is the synchronous truth (a double click must see `emitting` at once).
  const [confirm, setConfirm] = useState<DirectConfirmState>(IDLE);
  const confirmRef = useRef<DirectConfirmState>(IDLE);
  const readingsRef = useRef(readings);
  useEffect(() => { readingsRef.current = readings; }, [readings]);
  // The emission whose outcome the page still has to act on (§6): drawer path or direct.
  const awaiting = useRef<{ id: string; origin: "drawer" | "direct"; signature?: string; next?: string | null } | null>(null);
  // §4.3: the row whose action gets the focus once this one leaves — read in the DOM order at confirm time (the refresh may land first).
  const nextCell = (id: string): string | null => {
    const cells = [...document.querySelectorAll<HTMLElement>("[data-direct-cell]")].map((el) => el.dataset.directCell ?? "");
    const at = cells.indexOf(id);
    return at >= 0 ? cells[at + 1] ?? cells[at - 1] ?? null : null;
  };
  const setConfirmState = useCallback((next: DirectConfirmState) => { confirmRef.current = next; setConfirm(next); }, []);
  const focusCell = (id: string) => setTimeout(() => document.querySelector<HTMLButtonElement>(`[data-direct-cell="${CSS.escape(id)}"] button:not([disabled])`)?.focus(), 0);
  const dispatch = useCallback((action: DirectConfirmAction) => {
    const { state, effect } = stepDirectConfirm(confirmRef.current, action);
    if (state !== confirmRef.current) setConfirmState(state);
    if (!effect) return;
    const r = readingsRef.current.get(effect.id);
    // The machine checked `ready` and the signature on this very reading; send exactly what the rule checked (§2).
    if (!r) { console.error("[direct] confirmed row has no reading; nothing sent", effect.id); setConfirmState({ phase: "idle", last: { id: effect.id, reason: "gone" } }); return; }
    awaiting.current = { id: effect.id, origin: "direct", signature: effect.signature, next: nextCell(effect.id) };
    void submitInvoice({ consultationId: effect.id, detail: r.detail, origin: "direct" }, r.values).finally(() => {
      const after = stepDirectConfirm(confirmRef.current, { type: "settled" }).state;
      if (after !== confirmRef.current) setConfirmState(after);
    });
  }, [setConfirmState, submitInvoice]);
  // Every poll, filter or switch re-reads the rows: a changed signature, a row no longer ready or gone cancels (§4.1).
  useEffect(() => { dispatch({ type: "rowsChanged", readings }); }, [readings, dispatch]);
  const confirmingId = confirm.phase === "confirming" ? confirm.id : null;
  // Page-level cancellations: another tab, the drawer, phone view, session expired (§4.1); also checked when a confirmation starts.
  useEffect(() => {
    if (tab !== "queue") dispatch({ type: "cancel", reason: "tab" });
    else if (selectedId !== null) dispatch({ type: "cancel", reason: "drawer" });
    else if (readOnly) dispatch({ type: "cancel", reason: "mobile" });
    else if (sessionExpired) dispatch({ type: "cancel", reason: "session" });
  }, [tab, selectedId, readOnly, sessionExpired, dispatch, confirmingId]);
  // Esc, or a click / focus outside the row's action cell, cancels; Esc gives the focus back to its «Facturar» (§4.1, §4.3).
  useEffect(() => {
    if (!confirmingId) return;
    const inside = (t: EventTarget | null) => t instanceof Element && t.closest(`[data-direct-cell="${CSS.escape(confirmingId)}"]`) !== null;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { dispatch({ type: "cancel", reason: "user" }); focusCell(confirmingId); } };
    const onOutside = (e: Event) => { if (!inside(e.target)) dispatch({ type: "cancel", reason: "user" }); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onOutside); document.removeEventListener("focusin", onOutside); };
  }, [confirmingId, dispatch]);
  // §4.3: after a direct success the row leaves the list; the focus goes to the next row's action, else the search box.
  const focusAfter = useRef<{ gone: string; next: string | null } | null>(null);
  useEffect(() => {
    const f = focusAfter.current;
    if (!f || readings.has(f.gone)) return;
    focusAfter.current = null;
    setJustEmitted((cur) => (cur === f.gone ? null : cur));
    // Only the focus the removed row took with it: never pull it from where the person went meanwhile.
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = f.next ? document.querySelector<HTMLElement>(`[data-direct-cell="${CSS.escape(f.next)}"] button:not([disabled])`) : null;
    (next ?? document.querySelector<HTMLElement>('input[placeholder="Cliente, paciente o n.º de factura"]'))?.focus();
  }, [readings]);
  // §6: what the page does once an emission answered. Errors of a direct emission open that row's drawer with the error
  // (it lives in the hook, so it survives the drawer's reset); F.8 opens its dialog; a rejection is held (D9).
  useEffect(() => {
    const a = awaiting.current;
    if (!a || isSubmitting) return;
    if (externalMatch) return; // F.8: the dialog decides; the re-send sets `awaiting` again.
    awaiting.current = null;
    if (translatedError?.code === "rejected") setRejectedHolds((prev) => new Map(prev).set(a.id, translatedError));
    if (a.origin !== "direct") return;
    if (translatedError || emissionHolds.has(a.id)) { openDrawer(a.id); return; }
    focusAfter.current = { gone: a.id, next: a.next ?? null };
    setJustEmitted(a.id);
  }, [isSubmitting, translatedError, externalMatch, emissionHolds, openDrawer]);
  // F.8 «Emitir de todos modos» on a direct emission: re-read the row first; a changed or no longer ready row is not sent (§2.1).
  const resendDirectMatch = useCallback((names: string[]) => {
    const pending = externalMatch;
    if (!pending) return;
    const id = pending.target.consultationId;
    const r = readingsRef.current.get(id);
    const signature = awaiting.current?.id === id ? awaiting.current.signature : undefined;
    if (!r || r.kind !== "ready" || r.signature !== signature) {
      awaiting.current = null;
      clearExternalMatch();
      setConfirmState({ phase: "idle", last: { id, reason: r && r.kind === "ready" ? "changed" : "not_ready" } });
      return;
    }
    setConfirmState({ phase: "emitting", id, signature: r.signature });
    void submitInvoice({ consultationId: id, detail: r.detail, origin: "direct" }, r.values, names).finally(() => {
      if (confirmRef.current.phase === "emitting") setConfirmState(IDLE);
    });
  }, [externalMatch, clearExternalMatch, setConfirmState, submitInvoice]);
  const direct: QueueDirect | undefined = directOn ? {
    paymentMode: mapping?.invoicePaymentMode ?? "contado", readings, state: confirm, retryAttempt,
    onFacturar: (id) => dispatch({ type: "ask", id, reading: readings.get(id) }),
    onConfirm: (id) => dispatch({ type: "confirm", id, reading: readingsRef.current.get(id) }),
    onCancel: () => { const id = confirmRef.current.phase === "confirming" ? confirmRef.current.id : null; dispatch({ type: "cancel", reason: "user" }); if (id) focusCell(id); },
  } : undefined;

  const handleDownload = useCallback(async (invoiceId: string, format: "pdf" | "xml") => {
    setBusyDownload({ invoiceId, format });
    const entry = history.find((e) => e.invoiceId === invoiceId);
    const readableName = entry?.invoiceNumber ?? invoiceId;
    const isCreditNote = isCreditNoteKind(entry?.documentKind);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/${format}`);
      notifySessionExpired(res.status);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new SiigoApiError(data?.error?.code ?? "default", data?.error?.message ?? `Error al descargar el ${format.toUpperCase()}.`, res.status);
      }
      const blob = await res.blob();
      saveBlob(blob, `${isCreditNote ? "nota-credito" : "factura"}-${readableName}.${format}`);
      showToast(`${format.toUpperCase()} de la ${isCreditNote ? "nota crédito" : "factura"} ${readableName} descargado con éxito.`, "ok");
    } catch {
      // M-33: the translator's «No se pudo emitir la factura…» is about emitting, not downloading: say what failed.
      showToast(`No se pudo descargar el ${format.toUpperCase()} de ${readableName}.`, "err", downloadFailureHint(entry?.status, format));
    } finally {
      setBusyDownload(null);
    }
  }, [showToast, history]);

  // P4/A2 «Recibo hecho»: only a note in `invoices` (never Siigo). `true` = saved; the row keeps the server's date.
  const handleConfirmReceipt = useCallback(async (invoiceId: string): Promise<boolean> => {
    try {
      const { ok, data } = await apiRequest<{ receiptConfirmedAt?: string; error?: { message?: string } }>(`/api/invoice-history/${encodeURIComponent(invoiceId)}/receipt`, { method: "POST" });
      const at = ok && typeof data?.receiptConfirmedAt === "string" ? new Date(data.receiptConfirmedAt) : null;
      if (!at || Number.isNaN(at.getTime())) { showToast(data?.error?.message ?? "No se pudo guardar la marca del recibo. Reintente.", "err"); return false; }
      historyPage.patchEntries((prev) => prev.map((e) => (e.invoiceId === invoiceId ? { ...e, receiptConfirmedAt: at } : e))); void historyPage.reload(); // the counter and the sum of «Recibos por hacer» come from the server
      return true;
    } catch {
      showToast("Error de red al guardar la marca del recibo. Reintente.", "err");
      return false;
    }
  }, [showToast, historyPage.patchEntries, historyPage.reload]);

  const handleAnnul = useCallback((invoiceId: string) => {
    const row = buildInvoiceHistory(history, rows).find((r) => r.invoiceId === invoiceId);
    if (row && isCreditNoteKind(row.documentKind)) { showToast("Una nota crédito no se puede anular.", "warn"); return; }
    if (!row || row.status !== "Accepted") { showToast("Solo se pueden anular facturas aceptadas por la DIAN.", "warn"); return; }
    if (!row.cufe) { showToast("La factura no tiene CUFE; no se puede emitir nota crédito.", "warn"); return; }
    setAnnulTarget(row); setAnnulError(null);
  }, [history, rows, showToast]);

  const handleAnnulConfirm = useCallback(async (reason: AnnulmentReason) => {
    if (!annulTarget) return;
    // NOT gated on the emission mode. creditNote.ts sets `stamp: { send: true }`
    // unconditionally (DIAN Resolución 000042) and the Siigo base URL comes from
    // the server, so the client mode affects invoices only. Blocking here stopped
    // a legally required annulment for a reason that does not apply to it.
    setIsAnnulling(true); setAnnulError(null); setAnnulRetryAttempt(0);
    try {
      // Task 12.5 (D2) — the client sends only the intent. The credit note is
      // built server-side from the invoice Siigo stamped (12.4).
      const idemKey = generateIdempotencyKey();
      const response = await retryWithBackoff(async () => {
        const { ok, status, data } = await sendOrLost("credit_note", () => apiRequest<{ id: string; cufe?: string; status?: string; observations?: string; error?: { code?: string; message?: string } }>("/api/credit-notes", {
          method: "POST",
          idempotencyKey: idemKey,
          body: { consultationId: annulTarget.consultationId, invoiceId: annulTarget.invoiceId, reason },
        }));
        if (!ok) throw failureError("credit_note", status, data, "Error al generar la nota crédito.");
        // A 2xx with an unparseable/empty body is a server bug, not "no credit
        // note was created" — must fail loudly, never silently return undefined
        // as if the annulment succeeded. M.4: and the document may exist, so it reads as "unknown".
        if (data === null) throw lostResponseError("credit_note", status);
        return data;
      }, { maxRetries: 5, nonRetryableCodes: SERVER_RETRIED_CODES, onRetry: (n) => setAnnulRetryAttempt(n) });
      // The server's rows win; without them (older server) the row is built
      // here, as before 4.4.
      const server = parseHistoryResult(response);
      const local = buildAnnulmentHistory(
        { consultationId: annulTarget.consultationId, invoiceId: annulTarget.invoiceId },
        history.find((e) => e.invoiceId === annulTarget.invoiceId),
        response,
        new Date(),
      );
      const creditNoteStatus = (server?.entry ?? local.creditNoteEntry).status;
      void reloadHistory();
      if (server?.persisted === false) warnHistoryNotPersisted(`Nota crédito ${siigoDocLabel((server?.entry ?? local.creditNoteEntry).invoiceNumber)}`);
      setAnnulTarget(null);
      // M-24: el número visible (NC-1-322 / FV-1-2061), no el GUID de Siigo; sin número conocido, el id.
      const creditNoteLabel = (server?.entry ?? local.creditNoteEntry).invoiceNumber ?? siigoDocLabel(null);
      const invoiceLabel = history.find((e) => e.invoiceId === annulTarget.invoiceId)?.invoiceNumber ?? siigoDocLabel(null);
      showToast(annulmentToastMessage(creditNoteLabel, invoiceLabel, creditNoteStatus), annulmentToastTone(creditNoteStatus));
      void loadCreditNoteQueue();
    } catch (error) {
      const te = translateSiigoError(error);
      const view = annulmentErrorView(te, error instanceof SiigoApiError ? error.status : undefined);
      setAnnulError(view);
      // M.4 — the annulment may exist: show what the server now says instead of inviting a second try.
      if (view.kind !== "error" || isClaimConflict(error)) { void reloadHistory(); void loadCreditNoteQueue(); void handleRefresh(); }
    } finally { setIsAnnulling(false); }
  }, [annulTarget, showToast, reloadHistory, warnHistoryNotPersisted, history, loadCreditNoteQueue, handleRefresh]);

  // C-19 — emit a PARTIAL credit note mirrored from Provet. One attempt, no
  // automatic retry: an ambiguous failure leaves the claim `unknown` on the
  // server, and a blind retry would only come back as "already claimed".
  const handlePartialCreditNoteConfirm = useCallback(async (reason: number, observations: string) => {
    if (!cnTarget) return;
    setCnSubmitting(true); setCnError(null);
    try {
      // 13.13 — the original invoice may sit outside the loaded page: read that one row.
      const original = await loadOriginalInvoiceEntries(cnTarget.siigoInvoiceId, (url) => apiRequest(url, { cache: "no-store" }));
      const payload = buildPartialPayloadFromQueueItem(cnTarget, {
        history: original,
        mapping: options.mapping,
        siigoProducts: options.siigoProducts,
        documentTypeId: await readCreditNoteDocumentTypeId(),
        reason,
        observations: observations || undefined,
      });
      const { ok, status, data } = await sendOrLost("credit_note", () => apiRequest<{ id?: string; cufe?: string; status?: string; error?: { code?: string; message?: string } }>("/api/partial-credit-notes", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey(),
        body: { provetCreditNoteId: cnTarget.provetCreditNoteId, payload },
      }));
      if (!ok || !data?.id) {
        // M.4 — a 5xx without the server's JSON, or a 2xx without an id, says nothing about the document.
        const lost = (!ok && failureError("credit_note", status, data, "").code === CREDIT_NOTE_RESPONSE_LOST_CODE) || (ok && !data?.id);
        const view = lost
          ? partialCreditNoteErrorView({ lost: true, message: translateSiigoError(lostResponseError("credit_note", status)).message })
          : partialCreditNoteErrorView({ code: data?.error?.code, status, message: data?.error?.message ?? "No se pudo emitir la nota crédito." });
        setCnError(view);
        // M.9 — every failure reloads the NC queue; a 409 means another PC already took or closed this one.
        void loadCreditNoteQueue();
        if (status === 409 || view.kind === "unknown") void reloadHistory();
        return;
      }
      const server = parseHistoryResult(data);
      void reloadHistory();
      if (server?.persisted === false) warnHistoryNotPersisted(`Nota crédito ${siigoDocLabel(server?.entry?.invoiceNumber)}`);
      setCnTarget(null);
      showToast(`Nota crédito ${siigoDocLabel(server?.entry?.invoiceNumber)} emitida para la devolución #${cnTarget.provetCreditNoteId}`, "ok");
      void loadCreditNoteQueue();
    } catch (error) {
      const te = translateSiigoError(error);
      setCnError(
        te.code === CREDIT_NOTE_RESPONSE_LOST_CODE
          ? partialCreditNoteErrorView({ lost: true, message: te.message })
          : partialCreditNoteErrorView({
              message: error instanceof Error ? error.message : "No se pudo emitir la nota crédito.",
              // M-26 — nothing was sent: a runtime error, or the «no está lista para emitir (estado)» guard, is technical text.
              technical: error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError || cnTarget.state !== "ready",
            }),
      );
      if (te.code === CREDIT_NOTE_RESPONSE_LOST_CODE) { void loadCreditNoteQueue(); void reloadHistory(); }
    } finally {
      setCnSubmitting(false);
    }
  }, [cnTarget, options, reloadHistory, warnHistoryNotPersisted, showToast, loadCreditNoteQueue]);

  // The drawer's path: the consultation and detail open right now (an F.8 re-send reads them again, as before D3).
  const handleSubmit = useCallback(async (values: QuickEditFormValues, confirmedExternalMatches?: string[], customerRef?: CustomerRefInput | null) => {
    if (!selectedId) return;
    awaiting.current = { id: selectedId, origin: "drawer" };
    await submitInvoice({ consultationId: selectedId, detail: selectedDetail, origin: "drawer" }, values, confirmedExternalMatches, customerRef);
  }, [selectedId, selectedDetail, submitInvoice]);

  const handleClose = useCallback(() => { if (!isSubmitting) { setSelectedId(null); setDrawerFocus(undefined); resetEmission(); } }, [isSubmitting, resetEmission]);
  const handleQuickAction = useCallback((action: QuickAction) => { if (action === "reload") window.location.reload(); else if (action.startsWith("edit_")) clearEmissionError(); }, [clearEmissionError]);

  const emissionHeld = selectedId !== null && emissionHolds.has(selectedId);
  // E-08: the drawer of a consultation this tab saw rejected keeps saying so after a close (D9), never «Emitir» again.
  const drawerError = translatedError ?? (selectedId !== null ? rejectedHolds.get(selectedId) ?? null : null);

  // T16: si la ventana pasa a modo consulta (p. ej. se gira el celular) con un panel de emisión, anulación o nota crédito abierto, se cierra
  // (sin tocar uno que está enviando: ese termina y se ve al volver).
  useEffect(() => {
    if (!readOnly) return;
    handleClose();
    if (!isAnnulling) setAnnulTarget(null);
    if (!cnSubmitting) setCnTarget(null);
  }, [readOnly, handleClose, isAnnulling, cnSubmitting]);

  const dianRejected = historyPage.rejectedCount;
  // C-UX.1 — the credit-note queue lives in its own tab, so its count must stay visible from the others:
  // red when any is overdue (or the list could not be read), never silent.
  const cnPending = cnQueue?.items.filter((i) => !i.outsideMarked).length ?? 0;
  const cnOverdue = cnQueue?.meta.overdue ?? 0;
  const cnBadgeDanger = cnOverdue > 0 || cnLoadError !== null;
  const cnBadge = cnLoadError !== null ? "sin datos" : cnQueue !== null && cnPending > 0 ? String(cnPending) : null;

  return (
    <main className="flex h-full w-full flex-col bg-cool-grey">
      <NavBar />
      <SessionExpiredDialog open={sessionExpired} />
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
        <div role="tablist" aria-label="Secciones" className="flex shrink-0 gap-1 px-1">
          {TABS.filter((t) => !(readOnly && t.id === "creditNotes")).map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`inline-flex h-9 items-center gap-2 rounded-t-md border border-b-0 border-grid-line px-3.5 text-sm font-semibold ${tab === t.id ? "bg-pure-white text-slate-text shadow-[inset_0_3px_0_#0052CC]" : "bg-transparent text-muted hover:bg-pure-white/60"}`}>{t.label}
              {t.id === "creditNotes" && cnBadge !== null && (
                <span data-testid="cn-tab-badge" title={cnLoadError ?? (cnOverdue > 0 ? `${cnOverdue} vencida${cnOverdue === 1 ? "" : "s"}` : undefined)} aria-label={cnLoadError !== null ? "No se pudo leer la lista de notas crédito" : `${cnPending} pendiente${cnPending === 1 ? "" : "s"}${cnOverdue > 0 ? `, ${cnOverdue} vencida${cnOverdue === 1 ? "" : "s"}` : ""}`} className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full border px-1.5 text-xs font-bold ${cnBadgeDanger ? "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text" : "border-grid-line bg-cool-grey text-slate-text"}`}>{cnLoadError !== null && <AlertTriangle className="mr-1 h-3 w-3" aria-hidden="true" />}{cnBadge}</span>
              )}
            </button>
          ))}
        </div>
        {dianRejected > 0 && (
          <Alert
            tone="err"
            icon={<OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title={dianRejected === 1 ? "1 factura rechazada por la DIAN" : `${dianRejected} facturas rechazadas por la DIAN`}
            actions={<Button variant="secondary" size="sm" onClick={() => { setTab("history"); historyPage.setStatus("Rejected"); }}>Ver rechazadas</Button>}
          >
            {dianRejected === 1
              ? "No tiene validez legal. No la emita otra vez desde aquí: se duplicaría. Corrija los datos y reenvíela desde Siigo Nube."
              : "No tienen validez legal. No las emita otra vez desde aquí: se duplicarían. Corrija los datos y reenvíelas desde Siigo Nube."}
          </Alert>
        )}
        <ErrorBanner error={historyWarning} retryAttempt={0} maxRetries={5} onQuickAction={handleQuickAction} onDismiss={() => setHistoryWarning(null)} />
        <ErrorBanner error={selectedId !== null ? null : displayError} retryAttempt={selectedId !== null ? 0 : retryAttempt} maxRetries={5} onQuickAction={handleQuickAction} onDismiss={handleDismissError} onRetry={() => void handleRefresh()} isAdmin={isAdmin} />
        {tab === "queue" && (
          <ConsultationQueue rows={awaitingVerdict ? [] : queueView.rows} unmappedByRow={unmappedByRow} siigoIndex={siigoIndex} hiddenInvoiced={queueView.hiddenInvoiced} stateUnverified={queueView.unverified && queueStateStatus !== null} isRefreshing={isRefreshing} isInitialLoading={isInitialLoading || awaitingVerdict} disableActions={disableActions || awaitingVerdict} onRefresh={handleRefreshConsultations} syncWindowDays={syncWindowDays} onInvoiceClick={openDrawer} direct={direct} onShowHistory={() => setTab("history")} isAdmin={isAdmin} refreshSeconds={Math.round(resolvePollMs() / 1000)} listAsOf={isConnectionNotice(queueFetchError) ? lastOkAt : null} connectionIssue={isConnectionNotice(queueFetchError)} />
        )}
        {tab === "creditNotes" && (
          <CreditNoteQueuePanel isAdmin={isAdmin} data={cnQueue} isLoading={cnLoading} loadError={cnLoadError} onRefresh={() => void loadCreditNoteQueue()} onEmit={(item) => { setCnError(null); setCnTarget(item); }} context={cnRowContext} onGoToInvoice={handleCnGoToInvoice} onGoToQueue={() => setTab("queue")} onMarkOutside={outsideMark.open} onUnmarkOutside={(item) => void outsideMark.undo(item)} unmarkingId={outsideMark.unmarkingId} loadedAt={cnLoadedAt} />
        )}
        {tab === "history" && (
          <InvoiceHistory onGoToQueue={() => setTab("queue")} entries={history} rows={rows} receipts={historyPage.receipts} total={historyPage.total} page={historyPage.page} pageSize={historyPage.pageSize} status={historyPage.status} search={historyPage.search} sort={historyPage.sort} onPageChange={historyPage.setPage} onPageSizeChange={historyPage.setPageSize} onStatusChange={historyPage.setStatus} onSearchChange={historyPage.setSearch} onSort={historyPage.toggleSort} isLoading={historyPage.isLoading && !historyPage.hasLoaded} isRefreshing={historyPage.isLoading && historyPage.hasLoaded} loadError={historyPage.error} onRetry={() => void historyPage.reload()} loadedAt={historyPage.loadedAt} onClearFilters={() => { historyPage.setStatus("All"); historyPage.setSearch(""); }} notice={historyPage.notice} busyDownload={busyDownload} onDownload={handleDownload} onAnnul={readOnly ? undefined : handleAnnul} onViewSnapshot={setSnapshotTarget} onConfirmReceipt={readOnly ? undefined : handleConfirmReceipt} />
        )}
        {!readOnly && <QuickEditDrawer detail={selectedDetail} isSubmitting={isSubmitting} errorMessage={drawerError?.message ?? (emissionHeld ? EMISSION_OUTCOME_UNKNOWN_MESSAGE : null)} errorDetail={drawerError && showsOutcomeUnknownText(drawerError.code) ? null : drawerError?.detail ?? null} errorCode={drawerError?.code ?? null} errorSeverity={drawerError?.severity} errorQuickAction={drawerError?.quickAction} onQuickAction={handleQuickAction} retryAttempt={retryAttempt} maxRetries={5} isAdmin={isAdmin} emissionBlocked={emissionHeld} fallbackItemCode={options.fallbackItemCode} unmappedItems={unmappedItems} documentTypeId={options.documentTypeId} sellerId={options.sellerId} defaultCity={options.mapping?.defaultCity} defaultFiscalResponsibility={options.mapping?.defaultFiscalResponsibility} paymentMode={options.mapping?.invoicePaymentMode} gate={options.gate} isRetryingMode={isRetryingMode} onRetryMode={handleRetryMode} onClose={handleClose} onSubmit={(values, customerRef) => void handleSubmit(values, undefined, customerRef)} customerIdOnly={options.customerIdOnly} lock={editLock} rowState={selectedRow?.queueState ?? null} queueStateStatus={queueStateStatus} initialFocus={drawerFocus} />}
        <ExternalInvoiceMatchDialog
          matches={externalMatch?.matches ?? null}
          busy={isSubmitting}
          onConfirm={(names) => { if (externalMatch) { if (externalMatch.target.origin === "drawer") void handleSubmit(externalMatch.values, names, externalMatch.customerRef); else resendDirectMatch(names); } }}
          onCancel={() => { if (!isSubmitting) { clearExternalMatch(); awaiting.current = null; } }}
        />
        <CreditNoteOutsideDialog item={outsideMark.target} clientPatient={outsideMark.target ? [cnRowContext(outsideMark.target).client, cnRowContext(outsideMark.target).patient].filter(Boolean).join(" · ") : undefined} siigoNumber={outsideMark.siigoNumber} onSiigoNumberChange={outsideMark.setSiigoNumber} busy={outsideMark.busy} error={outsideMark.error} onConfirm={() => void outsideMark.confirm()} onCancel={outsideMark.close} />
        {!readOnly && <CreditNoteModal modeNote={creditNoteModeNote(options.gate)} row={annulTarget} kind={annulKind} isSubmitting={isAnnulling} error={annulError} retryAttempt={annulRetryAttempt} maxRetries={5} onClose={() => { if (!isAnnulling) setAnnulTarget(null); }} onConfirm={handleAnnulConfirm} />}
        {!readOnly && <PartialCreditNoteDrawer modeNote={creditNoteModeNote(options.gate)} item={cnTarget} original={cnOriginal} fallbackClient={cnQueueClient} isSubmitting={cnSubmitting} error={cnError} onClose={() => { if (!cnSubmitting) setCnTarget(null); }} onConfirm={(reason, obs) => void handlePartialCreditNoteConfirm(reason, obs)} />}
        <InvoiceSnapshotDrawer row={snapshotTarget} onClose={() => setSnapshotTarget(null)} />
        <ToastRegion>
          {toast && (
            <Toast tone={toast.tone} icon={<ToastIcon tone={toast.tone} />} title={toast.title} onDismiss={dismissToast}>{toast.detail}</Toast>
          )}
        </ToastRegion>
      </div>
    </main>
  );
}