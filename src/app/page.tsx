"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, OctagonAlert } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { NavBar } from "@/components/NavBar";
import { ConsultationQueue } from "@/components/ConsultationQueue";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { creditModeBlockView } from "@/mappers/creditModeView";
import { InvoiceHistory, isCreditNoteKind } from "@/components/InvoiceHistory";
import { InvoiceSnapshotDrawer } from "@/components/InvoiceSnapshotDrawer";
import { CreditNoteModal } from "@/components/CreditNoteModal";
import { CreditNoteQueuePanel, type CreditNoteRowContext } from "@/components/CreditNoteQueuePanel";
import { PartialCreditNoteDrawer } from "@/components/PartialCreditNoteDrawer";
import { buildPartialPayloadFromQueueItem, parseCreditNoteQueueResponse, type CreditNoteQueueResponse } from "@/mappers/creditNoteQueueView";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import {
  buildInvoicePayloadFromQuickEdit,
  buildQuickEditDetailFromQueueRow,
  formatCOP,
  sumQuickEditItems,
  type QuickEditFormValues,
} from "@/mappers/consultationQueue";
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
import { siigoInvoiceResponseSchema } from "@/schemas/siigo";
import { findUnmappedItems } from "@/mappers/provetToSiigo";
import {
  translateSiigoError,
  retryWithBackoff,
  SERVER_RETRIED_CODES,
  EMISSION_OUTCOME_UNKNOWN_MESSAGE,
  advanceEmissionHolds,
  failureError,
  holdsEmission,
  sendOrLost,
  showsOutcomeUnknownText,
  lostResponseError,
  isClaimConflict,
  CREDIT_NOTE_RESPONSE_LOST_CODE,
  type TranslatedError,
  type QuickAction,
} from "@/services/errorTranslator";
import { apiRequest, notifySessionExpired, onSessionExpired } from "@/services/apiClient";
import { annulmentToastTone, dianCheckToastTone } from "@/components/toastTones";
import { Toast, ToastRegion, type ToastTone } from "@/components/ui/Toast";
import { SessionExpiredDialog } from "@/components/SessionExpiredDialog";
import { ExternalInvoiceMatchDialog } from "@/components/ExternalInvoiceMatchDialog";
import { externalInvoiceMatchErrorSchema, type ExternalInvoiceMatch } from "@/schemas/invoiceRequest";
import { annulmentErrorView, partialCreditNoteErrorView, type CreditNoteErrorView } from "@/components/creditNoteErrorView";
import { applyDianCheckToHistory, dianCheckToastMessage, parseDianCheckResponse } from "@/mappers/dianCheck";
import { ErrorBanner } from "@/components/ErrorBanner";
import { useEmissionOptions, readCreditNoteDocumentTypeId } from "@/hooks/useEmissionOptions";
import { EMISSION_GATE_MESSAGES } from "@/mappers/emissionModeState";
import { resolvePollMs, useConsultationQueue } from "@/hooks/useConsultationQueue";
import { useInvoiceHistoryPage } from "@/hooks/useInvoiceHistoryPage";
import { loadOriginalInvoiceEntries } from "@/mappers/invoiceHistoryPage";
import { useEditLock } from "@/hooks/useEditLock";
import { useQueueStatePoll } from "@/hooks/useQueueStatePoll";
import { useIsReadOnlyViewport } from "@/hooks/useIsReadOnlyViewport";
import { partitionQueueRows } from "@/mappers/queueStateWire";

type Tab = "queue" | "history" | "creditNotes";

const TABS: { id: Tab; label: string }[] = [{ id: "queue", label: "Por facturar" }, { id: "history", label: "Historial de facturas" }, { id: "creditNotes", label: "Notas crédito" }];

function ToastIcon({ tone }: { tone: ToastTone }) {
  const cls = "mt-0.5 h-4 w-4 shrink-0";
  if (tone === "ok") return <CheckCircle2 className={cls} aria-hidden="true" />;
  if (tone === "info") return <Info className={cls} aria-hidden="true" />;
  if (tone === "warn") return <AlertTriangle className={cls} aria-hidden="true" />;
  return <OctagonAlert className={cls} aria-hidden="true" />;
}

/** F.8 — a 409 `external_invoice_match` read by the client: nothing was sent, the dialog takes over. */
class ExternalMatchFound extends Error {
  constructor(readonly matches: ExternalInvoiceMatch[]) {
    super("external_invoice_match");
    this.name = "ExternalMatchFound";
  }
}

export default function HomePage() {
  const { rows, isInitialLoading, isRefreshing, fetchError: queueFetchError, lastOkAt, syncWindowDays, queueStateStatus, siigoIndex, verifiedInvoicedIds, verifiedPollSeq, mergeQueueState, clearFetchError, handleRefresh } = useConsultationQueue();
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
  useEffect(() => setIsAdmin(document.cookie.split("; ").some((c) => c === "vet_role=admin")), []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // T5 soft lock: advisory warning only, never gates emission (editLockStore is not imported by any fiscal route).
  const editLock = useEditLock(selectedId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // F.8 — the live Siigo search found hand-made FVs: the form values wait for «Emitir de todos modos».
  const [externalMatch, setExternalMatch] = useState<{ values: QuickEditFormValues; matches: ExternalInvoiceMatch[] } | null>(null);
  const [translatedError, setTranslatedError] = useState<TranslatedError | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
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
  const [busyDianCheck, setBusyDianCheck] = useState<string | null>(null);
  const [isRetryingMode, setIsRetryingMode] = useState(false);
  // M.4 — consultations whose emission ended without a known outcome (id → verified polls seen since).
  // «Emitir Factura» stays off for them until `advanceEmissionHolds` lets them go.
  const [emissionHolds, setEmissionHolds] = useState<ReadonlyMap<string, number>>(() => new Map());
  // Task 13.13 — one server page, not the whole table; polling pauses while a document is being issued or annulled.
  const historyPage = useInvoiceHistoryPage({ paused: isSubmitting || isAnnulling });
  const history = historyPage.entries;
  const options = useEmissionOptions();
  // C-19 — partial credit-note queue.
  const [cnQueue, setCnQueue] = useState<CreditNoteQueueResponse | null>(null);
  const [cnLoading, setCnLoading] = useState(true);
  const [cnLoadError, setCnLoadError] = useState<string | null>(null);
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
    const row = rows.find((r) => r.id === item.consultationId);
    return { client: inv?.clientName ?? row?.clientName, patient: inv?.patientName ?? row?.patientName, invoiceNumber: inv?.invoiceNumber, creditBlock: inv ? creditModeBlockView(inv.paymentMode) : undefined };
  }, [cnHistoryRows, rows]);
  const handleCnGoToInvoice = useCallback((item: CreditNoteQueueItem) => {
    historyPage.setStatus("All");
    historyPage.setSearch(cnRowContext(item).invoiceNumber ?? item.siigoInvoiceId ?? "");
    setTab("history");
  }, [historyPage, cnRowContext]);
  const cnQueueClient = useMemo(() => (cnTarget ? rows.find((r) => r.id === cnTarget.consultationId) ?? null : null), [cnTarget, rows]);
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
    if (r.ok) showToast(`${r.count} consultas sincronizadas desde Provet`, "ok");
  }, [handleRefresh, showToast]);

  // `isRefreshing` is deliberately NOT here. The poll (every 20 s) and the manual refresh both set it, and with
  // production data a refresh takes seconds, so every «Facturar» button went grey on each tick. It protected
  // nothing: `rows` keep the previous list until the answer lands (so the button opens the same data it would
  // open one second earlier), and emission is guarded on the server (claim, Provet total, finalized invoice).
  const disableActions = isInitialLoading || isSubmitting;
  // Invoice emission is gated on options.gate.canEmit, which requires the server
  // to have confirmed the mode in this session (or a cached `production`, whose
  // failure mode is a loud Siigo rejection rather than an unstamped invoice).
  // The gate is passed into QuickEditDrawer so the button is actually disabled.
  const handleRetryMode = useCallback(async () => {
    setIsRetryingMode(true);
    try { await options.refreshMode(); } finally { setIsRetryingMode(false); }
  }, [options]);
  const displayError = translatedError ?? queueFetchError;
  const handleDismissError = useCallback(() => { setTranslatedError(null); clearFetchError(); }, [clearFetchError]);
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
  // M.4 — only a completed Provet poll with a verified queueState counts toward releasing a hold (the light poll never does).
  const lastPollSeq = useRef(verifiedPollSeq);
  useEffect(() => {
    if (verifiedPollSeq === lastPollSeq.current) return;
    lastPollSeq.current = verifiedPollSeq;
    setEmissionHolds(advanceEmissionHolds);
  }, [verifiedPollSeq]);
  // M.6b — light poll: 5 s for the open row, 10 s for the listed rows (the Provet poll stays at 20 s).
  const listedIds = useMemo(() => queueView.rows.map((r) => r.id), [queueView.rows]);
  // Queue mark «Falta mapear»: the same check as the drawer, per row (pure, no calls). Silent until the Siigo catalog is
  // loaded: with an empty catalog every line would read «sin mapear» and the mark would lie.
  const unmappedByRow = useMemo(() => {
    const out = new Map<string, number>();
    if (siigoProducts.length === 0) return out;
    for (const row of queueView.rows) {
      if (row.items.length === 0 && row.total <= 0) continue;
      const n = findUnmappedItems(row.items, { mapping, siigoProducts, fallbackItemCode }).length;
      if (n > 0) out.set(row.id, n);
    }
    return out;
  }, [queueView.rows, mapping, siigoProducts, fallbackItemCode]);

  useQueueStatePoll({ openId: selectedId, pageIds: listedIds, pageEnabled: tab === "queue", onStates: mergeQueueState });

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
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${isCreditNote ? "nota-credito" : "factura"}-${readableName}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`${format.toUpperCase()} de la ${isCreditNote ? "nota crédito" : "factura"} ${readableName} descargado con éxito.`, "ok");
    } catch {
      // M-33: the translator's «No se pudo emitir la factura…» is about emitting, not downloading: say what failed.
      showToast(`No se pudo descargar el ${format.toUpperCase()} de ${readableName}.`, "err", "Intente de nuevo en un minuto.");
    } finally {
      setBusyDownload(null);
    }
  }, [showToast, history]);

  // Task 11.12 — one row's «Consultar DIAN»: the server reads Siigo (≤ 1/min per row) and returns the row as it is now.
  const handleCheckDian = useCallback(async (invoiceId: string) => {
    setBusyDianCheck(invoiceId);
    const label = history.find((e) => e.invoiceId === invoiceId)?.invoiceNumber ?? invoiceId;
    try {
      const { ok, data } = await apiRequest<{ error?: { message?: string } }>(`/api/invoices/${encodeURIComponent(invoiceId)}/dian-status`, { method: "POST" });
      const parsed = ok ? parseDianCheckResponse(data) : null;
      if (!parsed) { showToast(data?.error?.message ?? "No se pudo consultar el estado DIAN. Reintente en un momento.", "err"); return; }
      historyPage.patchEntries((prev) => applyDianCheckToHistory(prev, parsed.entry));
      showToast(dianCheckToastMessage(label, parsed), dianCheckToastTone(parsed));
    } catch {
      showToast("Error de red al consultar el estado DIAN. Reintente en un momento.", "err");
    } finally {
      // Another row's check may have started meanwhile: clear only this one's.
      setBusyDianCheck((current) => (current === invoiceId ? null : current));
    }
  }, [history, showToast, historyPage.patchEntries]);

  // P4/A2 «Recibo hecho»: only a note in `invoices` (never Siigo). `true` = saved; the row keeps the server's date.
  const handleConfirmReceipt = useCallback(async (invoiceId: string): Promise<boolean> => {
    try {
      const { ok, data } = await apiRequest<{ receiptConfirmedAt?: string; error?: { message?: string } }>(`/api/invoice-history/${encodeURIComponent(invoiceId)}/receipt`, { method: "POST" });
      const at = ok && typeof data?.receiptConfirmedAt === "string" ? new Date(data.receiptConfirmedAt) : null;
      if (!at || Number.isNaN(at.getTime())) { showToast(data?.error?.message ?? "No se pudo guardar la marca del recibo. Reintente.", "err"); return false; }
      historyPage.patchEntries((prev) => prev.map((e) => (e.invoiceId === invoiceId ? { ...e, receiptConfirmedAt: at } : e)));
      return true;
    } catch {
      showToast("Error de red al guardar la marca del recibo. Reintente.", "err");
      return false;
    }
  }, [showToast, historyPage.patchEntries]);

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
      if (server?.persisted === false) warnHistoryNotPersisted(`Nota crédito ${response.id}`);
      setAnnulTarget(null);
      // M-24: el número visible (NC-1-322 / FV-1-2061), no el GUID de Siigo; sin número conocido, el id.
      const creditNoteLabel = (server?.entry ?? local.creditNoteEntry).invoiceNumber ?? response.id;
      const invoiceLabel = history.find((e) => e.invoiceId === annulTarget.invoiceId)?.invoiceNumber ?? annulTarget.invoiceId;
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
      if (server?.persisted === false) warnHistoryNotPersisted(`Nota crédito ${data.id}`);
      setCnTarget(null);
      showToast(`Nota crédito ${data.id} emitida (NC Provet #${cnTarget.provetCreditNoteId})`, "ok");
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

  const handleSubmit = useCallback(async (values: QuickEditFormValues, confirmedExternalMatches?: string[]) => {
    if (!selectedId) return;
    // Defense in depth: the drawer button is already disabled when !canEmit.
    if (!options.gate.canEmit) {
      setExternalMatch(null);
      setTranslatedError({ code: "mode_not_confirmed", message: EMISSION_GATE_MESSAGES[options.gate.reason] ?? "No se pudo confirmar el modo de emisión.", severity: "warning", quickAction: "none", retryable: true });
      return;
    }
    setIsSubmitting(true); setTranslatedError(null); setRetryAttempt(0);
    try {
      const payload = buildInvoicePayloadFromQuickEdit([], [], [], selectedId, values, options, selectedDetail ?? undefined, { enforceTotalMatch: !values.netConfirmed });
      if (!payload) {
        setExternalMatch(null);
        setTranslatedError({ code: "payload_not_built", message: "No se pudo preparar la factura con estos datos. No se envió nada. Cierre el panel, vuelva a abrir la consulta y reintente; si se repite, avise a administración.", severity: "error", quickAction: "none", retryable: false });
        return;
      }
      // C-11 / D. Provet's own header total for this consultation, sent so the
      // server can check it against the lines without a Provet round-trip.
      // Thrown rather than defaulted: a missing value would silently disable
      // the server-side half of the guard.
      const expectedTotal = selectedDetail?.total;
      if (expectedTotal === undefined) throw new Error("No se pudo determinar el total de Provet para esta consulta.");
      const idemKey = generateIdempotencyKey();
      const { response, server } = await retryWithBackoff(async () => {
        const { ok, status, data } = await sendOrLost("invoice", () => apiRequest<{ error?: { code?: string; message?: string } }>("/api/invoices", {
          method: "POST",
          idempotencyKey: idemKey,
          // C-15. netConfirmed travels to the server as its own explicit
          // field — never inferred from the payload — so the route can
          // independently re-verify a real credit note before honoring it
          // (hasRealCreditNote). Sending it here does not by itself skip
          // anything: it does the same on the client side (enforceTotalMatch
          // above), which is exactly why layer D exists.
          // Task 4.5 — `history` is display-only; the server derives the rest
          // from the validated payload and writes the history row itself.
          // F.8 — only after the dialog: exactly the FVs it showed (the server re-checks the set).
          body: { consultationId: selectedId, expectedTotal, payload, netConfirmed: values.netConfirmed, history: { formSnapshot: values, patientName: selectedDetail?.patientName }, ...(confirmedExternalMatches ? { confirmedExternalMatches } : {}) },
        }));
        if (!ok && status === 409) {
          const match = externalInvoiceMatchErrorSchema.safeParse(data);
          if (match.success) throw new ExternalMatchFound(match.data.error.matches);
        }
        if (!ok) throw failureError("invoice", status, data, "Error al emitir la factura.");
        // siigoInvoiceResponseSchema.parse(null) already throws loudly on an
        // unparseable 2xx body — same fail-loud outcome as the original
        // `res.json()` throwing, just via Zod instead of a raw SyntaxError.
        // M.4: a 2xx the browser cannot read is "created, unknown which" — never the generic «verifique los datos».
        const parsed = siigoInvoiceResponseSchema.safeParse(data);
        if (!parsed.success) throw lostResponseError("invoice", status);
        return { response: parsed.data, server: parseHistoryResult(data) };
      }, { maxRetries: 5, nonRetryableCodes: SERVER_RETRIED_CODES, onRetry: (n) => setRetryAttempt(n) });
      setExternalMatch(null);
      void reloadHistory();
      if (server?.persisted === false) warnHistoryNotPersisted(`Factura ${response.number ?? response.id} (CUFE ${response.cufe || "pendiente"})`);
      // C-19 — a consultation with a partial credit note just got its
      // invoice: its credit note may now be ready to emit.
      void loadCreditNoteQueue();
      // The server's per-row state is the queue's only filter now (5.7/5.9): ask
      // for it again so the row just emitted (or rejected) leaves the list at once
      // instead of staying billable until the next poll. Not a history filter: a
      // re-billable annulled consultation has history rows and must stay listed.
      void handleRefresh();
      const number = response.number ?? response.id;
      if (response.status === "Accepted") {
        setSelectedId(null);
        // E-13: number, client and value; the CUFE is in the history, not in a toast.
        const client = selectedDetail?.clientName;
        showToast(`Factura ${number} emitida.`, "ok", [client, formatCOP(sumQuickEditItems(selectedDetail?.items ?? [])).replace("$", "$ "), "aceptada por la DIAN"].filter(Boolean).join(" · "));
      }
      else if (response.status === "Rejected") { setTranslatedError({ code: "rejected", message: `La DIAN rechazó la factura ${number}. No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube.`, detail: response.stamp?.errors || response.stamp?.observations || undefined, severity: "error", quickAction: "none", retryable: false }); }
      else {
        setSelectedId(null);
        showToast("Factura enviada, esperando a la DIAN.", "warn", "No hay que hacer nada.");
      }
    } catch (error) {
      // F.8 — not an error: nothing was sent; the dialog asks to check Siigo Nube first.
      if (error instanceof ExternalMatchFound) {
        setExternalMatch({ values, matches: error.matches });
        return;
      }
      setExternalMatch(null);
      console.error("Invoice emission failed:", error);
      const te = translateSiigoError(error);
      setTranslatedError(te);
      // M.4 — the invoice may exist (or another puesto holds the claim): no second try from here, and
      // the queue is read again at once so the row shows what the server now knows.
      if (holdsEmission(te.code)) {
        setEmissionHolds((prev) => new Map(prev).set(selectedId, 0));
        void handleRefresh();
        void reloadHistory();
      }
    } finally { setIsSubmitting(false); setRetryAttempt(0); }
  }, [selectedId, selectedDetail, options, showToast, reloadHistory, warnHistoryNotPersisted, loadCreditNoteQueue, handleRefresh]);

  const handleClose = useCallback(() => { if (!isSubmitting) { setSelectedId(null); setTranslatedError(null); setRetryAttempt(0); setExternalMatch(null); } }, [isSubmitting]);
  const handleQuickAction = useCallback((action: QuickAction) => { if (action.startsWith("edit_")) setTranslatedError(null); }, []);

  const emissionHeld = selectedId !== null && emissionHolds.has(selectedId);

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
  const cnPending = cnQueue?.items.length ?? 0;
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
          <ConsultationQueue rows={queueView.rows} unmappedByRow={unmappedByRow} siigoIndex={siigoIndex} hiddenInvoiced={queueView.hiddenInvoiced} stateUnverified={queueView.unverified && queueStateStatus !== null} isRefreshing={isRefreshing} isInitialLoading={isInitialLoading} disableActions={disableActions} onRefresh={handleRefreshConsultations} syncWindowDays={syncWindowDays} onInvoiceClick={(id) => setSelectedId(id)} onShowHistory={() => setTab("history")} isAdmin={isAdmin} refreshSeconds={Math.round(resolvePollMs() / 1000)} listAsOf={queueFetchError && "kind" in queueFetchError ? lastOkAt : null} connectionIssue={!!queueFetchError && "kind" in queueFetchError} />
        )}
        {tab === "creditNotes" && (
          <CreditNoteQueuePanel data={cnQueue} isLoading={cnLoading} loadError={cnLoadError} onRefresh={() => void loadCreditNoteQueue()} onEmit={(item) => { setCnError(null); setCnTarget(item); }} context={cnRowContext} onGoToInvoice={handleCnGoToInvoice} onGoToQueue={() => setTab("queue")} />
        )}
        {tab === "history" && (
          <InvoiceHistory entries={history} rows={rows} total={historyPage.total} page={historyPage.page} pageSize={historyPage.pageSize} status={historyPage.status} search={historyPage.search} sort={historyPage.sort} onPageChange={historyPage.setPage} onPageSizeChange={historyPage.setPageSize} onStatusChange={historyPage.setStatus} onSearchChange={historyPage.setSearch} onSort={historyPage.toggleSort} isLoading={historyPage.isLoading && !historyPage.hasLoaded} isRefreshing={historyPage.isLoading && historyPage.hasLoaded} loadError={historyPage.error} onRetry={() => void historyPage.reload()} loadedAt={historyPage.loadedAt} onClearFilters={() => { historyPage.setStatus("All"); historyPage.setSearch(""); }} notice={historyPage.notice} busyDownload={busyDownload} onDownload={handleDownload} onAnnul={readOnly ? undefined : handleAnnul} onViewSnapshot={setSnapshotTarget} onCheckDian={readOnly ? undefined : handleCheckDian} onConfirmReceipt={readOnly ? undefined : handleConfirmReceipt} busyDianCheck={busyDianCheck} />
        )}
        {!readOnly && <QuickEditDrawer detail={selectedDetail} isSubmitting={isSubmitting} errorMessage={translatedError?.message ?? (emissionHeld ? EMISSION_OUTCOME_UNKNOWN_MESSAGE : null)} errorDetail={translatedError && showsOutcomeUnknownText(translatedError.code) ? null : translatedError?.detail ?? null} errorCode={translatedError?.code ?? null} errorSeverity={translatedError?.severity} errorQuickAction={translatedError?.quickAction} onQuickAction={handleQuickAction} retryAttempt={retryAttempt} maxRetries={5} isAdmin={isAdmin} emissionBlocked={emissionHeld} fallbackItemCode={options.fallbackItemCode} unmappedItems={unmappedItems} documentTypeId={options.documentTypeId} sellerId={options.sellerId} defaultCity={options.mapping?.defaultCity} defaultFiscalResponsibility={options.mapping?.defaultFiscalResponsibility} paymentMode={options.mapping?.invoicePaymentMode} gate={options.gate} isRetryingMode={isRetryingMode} onRetryMode={handleRetryMode} onClose={handleClose} onSubmit={handleSubmit} lock={editLock} rowState={selectedRow?.queueState ?? null} queueStateStatus={queueStateStatus} />}
        <ExternalInvoiceMatchDialog
          matches={externalMatch?.matches ?? null}
          busy={isSubmitting}
          onConfirm={(names) => { if (externalMatch) void handleSubmit(externalMatch.values, names); }}
          onCancel={() => { if (!isSubmitting) setExternalMatch(null); }}
        />
        {!readOnly && <CreditNoteModal row={annulTarget} isSubmitting={isAnnulling} error={annulError} retryAttempt={annulRetryAttempt} maxRetries={5} onClose={() => { if (!isAnnulling) setAnnulTarget(null); }} onConfirm={handleAnnulConfirm} />}
        {!readOnly && <PartialCreditNoteDrawer item={cnTarget} original={cnOriginal} fallbackClient={cnQueueClient} isSubmitting={cnSubmitting} error={cnError} onClose={() => { if (!cnSubmitting) setCnTarget(null); }} onConfirm={(reason, obs) => void handlePartialCreditNoteConfirm(reason, obs)} />}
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