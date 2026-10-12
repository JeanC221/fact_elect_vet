"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { ConsultationQueue } from "@/components/ConsultationQueue";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { InvoiceHistory } from "@/components/InvoiceHistory";
import { InvoiceSnapshotDrawer } from "@/components/InvoiceSnapshotDrawer";
import { CreditNoteModal } from "@/components/CreditNoteModal";
import { CreditNoteQueuePanel } from "@/components/CreditNoteQueuePanel";
import { PartialCreditNoteDrawer } from "@/components/PartialCreditNoteDrawer";
import { buildPartialPayloadFromQueueItem, parseCreditNoteQueueResponse, type CreditNoteQueueResponse } from "@/mappers/creditNoteQueueView";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import {
  buildInvoicePayloadFromQuickEdit,
  buildPaymentOptions,
  buildQuickEditDetail,
  type QuickEditDetail,
  type QuickEditFormValues,
} from "@/mappers/consultationQueue";
import {
  buildInvoiceHistory,
  buildAnnulmentHistory,
  annulmentToastMessage,
  applyAnnulmentToHistory,
  buildPartialCreditNoteEntry,
  toInvoiceHistoryEntry,
  serializeInvoiceHistory,
  parseInvoiceHistory,
  parseHistoryResult,
  countDianRejected,
  historyNotPersistedMessage,
  invoiceHistoryEntrySchema,
  type InvoiceHistoryEntry,
  type InvoiceHistoryRow,
} from "@/mappers/invoiceHistory";
import { type AnnulmentReason } from "@/mappers/creditNote";
import { generateIdempotencyKey, SiigoApiError } from "@/services/siigoApi";
import { siigoInvoiceResponseSchema } from "@/schemas/siigo";
import { findUnmappedItems } from "@/mappers/provetToSiigo";
import { translateSiigoError, retryWithBackoff, SERVER_RETRIED_CODES, type TranslatedError, type QuickAction } from "@/services/errorTranslator";
import { apiRequest } from "@/services/apiClient";
import { applyDianCheckToHistory, dianCheckToastMessage, parseDianCheckResponse } from "@/mappers/dianCheck";
import { ErrorBanner } from "@/components/ErrorBanner";
import { mockClients, mockConsultations, mockPatients } from "@/mocks/provet";
import { useEmissionOptions, readCreditNoteDocumentTypeId } from "@/hooks/useEmissionOptions";
import { EMISSION_GATE_MESSAGES } from "@/mappers/emissionModeState";
import { useConsultationQueue } from "@/hooks/useConsultationQueue";
import { useEditLock } from "@/hooks/useEditLock";
import { partitionQueueRows } from "@/mappers/queueStateWire";

type Tab = "queue" | "history";

const TABS: { id: Tab; label: string }[] = [{ id: "queue", label: "Cola de Consultas" }, { id: "history", label: "Historial de Facturas" }];
const HISTORY_STORAGE_KEY = "fact_vet.invoiceHistory";

export default function HomePage() {
  const { rows, isInitialLoading, isRefreshing, fetchError: queueFetchError, syncWindowDays, queueStateStatus, clearFetchError, handleRefresh } = useConsultationQueue();
  const [history, setHistory] = useState<InvoiceHistoryEntry[]>([]);
  const [tab, setTab] = useState<Tab>("queue");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // T5 soft lock: advisory warning only, never gates emission (editLockStore is not imported by any fiscal route).
  const editLock = useEditLock(selectedId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [translatedError, setTranslatedError] = useState<TranslatedError | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  // Task 4.5 — Siigo accepted the document but the server could not record it.
  // Not a timed toast: it stays until dismissed (the user must not re-emit).
  const [historyWarning, setHistoryWarning] = useState<TranslatedError | null>(null);
  const [annulTarget, setAnnulTarget] = useState<InvoiceHistoryRow | null>(null);
  const [snapshotTarget, setSnapshotTarget] = useState<InvoiceHistoryRow | null>(null);
  const [isAnnulling, setIsAnnulling] = useState(false);
  const [annulError, setAnnulError] = useState<string | null>(null);
  const [busyDownload, setBusyDownload] = useState<{ invoiceId: string; format: "pdf" | "xml" } | null>(null);
  const [busyDianCheck, setBusyDianCheck] = useState<string | null>(null);
  const [isRetryingMode, setIsRetryingMode] = useState(false);
  const options = useEmissionOptions();
  // C-19 — partial credit-note queue.
  const [cnQueue, setCnQueue] = useState<CreditNoteQueueResponse | null>(null);
  const [cnLoading, setCnLoading] = useState(true);
  const [cnLoadError, setCnLoadError] = useState<string | null>(null);
  const [cnTarget, setCnTarget] = useState<CreditNoteQueueItem | null>(null);
  const [cnSubmitting, setCnSubmitting] = useState(false);
  const [cnError, setCnError] = useState<string | null>(null);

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
        setCnLoadError("Respuesta inesperada al consultar las notas crédito pendientes. No se muestra la lista para no dar una falsa tranquilidad.");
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

  const fetchHistoryFromServer = useCallback(async (): Promise<InvoiceHistoryEntry[] | null> => {
    try {
      const { ok, data } = await apiRequest("/api/invoice-history", { cache: "no-store" });
      if (!ok) return null;
      return z.array(invoiceHistoryEntrySchema).parse(data);
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const server = await fetchHistoryFromServer();
      if (cancelled) return;
      if (server) {
        setHistory(server);
        try { window.localStorage.setItem(HISTORY_STORAGE_KEY, serializeInvoiceHistory(server)); }
        catch { /* storage full/unavailable — server copy is already the state */ }
        return;
      }
      const stored = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!stored) return;
      try { setHistory(parseInvoiceHistory(stored)); }
      catch { /* corrupt blob → keep empty */ }
    })();
    return () => { cancelled = true; };
  }, [fetchHistoryFromServer]);

  const refreshHistoryIfIdle = useCallback(async () => {
    if (isSubmitting || isAnnulling) return;
    const server = await fetchHistoryFromServer();
    if (!server) return;
    setHistory(server);
    try { window.localStorage.setItem(HISTORY_STORAGE_KEY, serializeInvoiceHistory(server)); }
    catch { /* storage full/unavailable */ }
  }, [fetchHistoryFromServer, isSubmitting, isAnnulling]);

  useEffect(() => {
    const POLL_MS = 20_000;
    const interval = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void refreshHistoryIfIdle();
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [refreshHistoryIfIdle]);

  useEffect(() => {
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") void refreshHistoryIfIdle();
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [refreshHistoryIfIdle]);

  // Task 4.5 — the server writes the history (4.3/4.4); this only mirrors the
  // row it returned into local state + the localStorage cache. An entry with the
  // same invoiceId replaces the existing one (a poll may have loaded it first).
  const updateHistory = useCallback((updater: (prev: InvoiceHistoryEntry[]) => InvoiceHistoryEntry[]) => {
    setHistory((prev) => {
      const next = updater(prev);
      try { window.localStorage.setItem(HISTORY_STORAGE_KEY, serializeInvoiceHistory(next)); }
      catch { /* localStorage unavailable/full — history still updates in memory */ }
      return next;
    });
  }, []);

  const warnHistoryNotPersisted = useCallback((documentLabel: string) => {
    setHistoryWarning({ code: "history_not_persisted", message: historyNotPersistedMessage(documentLabel), severity: "warning", quickAction: "none", retryable: false });
  }, []);

  const selectedDetail = useMemo(() => {
    if (!selectedId) return null;
    const detail = buildQuickEditDetail(mockConsultations, mockClients, mockPatients, selectedId, options.mapping);
    if (detail) return detail;
    const row = rows.find((r) => r.id === selectedId);
    if (!row) return null;
    const fallback: QuickEditDetail = {
      id: row.id,
      clientName: row.clientName,
      identificationType: row.identificationType,
      identificationNumber: row.identificationNumber,
      email: row.email,
      phone: row.phone,
      patientName: row.patientName,
      paymentMethod: "",
      paymentMethodOptions: buildPaymentOptions(options.mapping),
      total: row.total,
      items: row.items,
      createdAt: row.createdAt,
      totalMismatch: row.totalMismatch,
      fullyReversed: row.fullyReversed,
      hasCreditNote: row.hasCreditNote,
      customer: row.customer,
    };
    return fallback;
  }, [selectedId, rows, options.mapping]);

  // 10.10 — the lines the mapper would refuse (UnmappedItemError), shown in the drawer before submit.
  const { mapping, siigoProducts, fallbackItemCode } = options;
  const unmappedItems = useMemo(
    // A line-less $0 consultation is EmptyConsultationError's case: no mapping fixes it.
    () => (selectedDetail && (selectedDetail.items.length > 0 || selectedDetail.total > 0)
      ? findUnmappedItems(selectedDetail.items, { mapping, siigoProducts, fallbackItemCode })
      : []),
    [selectedDetail, mapping, siigoProducts, fallbackItemCode],
  );

  const showToast = useCallback((msg: string) => { setToast(msg); setTimeout(() => setToast(null), 3000); }, []);

  // Wrap the hook's refresh so a manual sync surfaces a success toast (fetch
  // logic, persistence & fallback live in useConsultationQueue).
  const handleRefreshConsultations = useCallback(async () => {
    const r = await handleRefresh();
    if (r.ok) showToast(`${r.count} consultas sincronizadas desde Provet`);
  }, [handleRefresh, showToast]);

  const disableActions = isInitialLoading || isRefreshing || isSubmitting;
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
  const invoicedConsultationIds = useMemo(
    () => new Set(history.map((e) => e.consultationId)),
    [history],
  );
  // Task 5.7 — the server's per-row state decides what is listed; the history
  // filter only applies when that state could not be verified (B10).
  const queueView = useMemo(
    () => partitionQueueRows(rows, queueStateStatus, invoicedConsultationIds),
    [rows, queueStateStatus, invoicedConsultationIds],
  );

  const handleDownload = useCallback(async (invoiceId: string, format: "pdf" | "xml") => {
    setBusyDownload({ invoiceId, format });
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/${format}`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new SiigoApiError(data?.error?.code ?? "default", data?.error?.message ?? `Error al descargar el ${format.toUpperCase()}.`, res.status);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const readableName = history.find((e) => e.invoiceId === invoiceId)?.invoiceNumber ?? invoiceId;
      a.download = `factura-${readableName}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`${format.toUpperCase()} de la factura ${readableName} descargado con éxito.`);
    } catch (error) {
      showToast(translateSiigoError(error).message);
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
      if (!parsed) { showToast(data?.error?.message ?? "No se pudo consultar el estado DIAN. Reintente en un momento."); return; }
      updateHistory((prev) => applyDianCheckToHistory(prev, parsed.entry));
      showToast(dianCheckToastMessage(label, parsed));
    } catch {
      showToast("Error de red al consultar el estado DIAN. Reintente en un momento.");
    } finally {
      // Another row's check may have started meanwhile: clear only this one's.
      setBusyDianCheck((current) => (current === invoiceId ? null : current));
    }
  }, [history, showToast, updateHistory]);

  const handleAnnul = useCallback((invoiceId: string) => {
    const row = buildInvoiceHistory(history, rows).find((r) => r.invoiceId === invoiceId);
    if (!row || row.status !== "Accepted") { showToast("Solo se pueden anular facturas aceptadas por la DIAN."); return; }
    if (!row.cufe) { showToast("La factura no tiene CUFE; no se puede emitir nota crédito."); return; }
    setAnnulTarget(row); setAnnulError(null);
  }, [history, rows, showToast]);

  const handleAnnulConfirm = useCallback(async (reason: AnnulmentReason) => {
    if (!annulTarget) return;
    // NOT gated on the emission mode. creditNote.ts sets `stamp: { send: true }`
    // unconditionally (DIAN Resolución 000042) and the Siigo base URL comes from
    // the server, so the client mode affects invoices only. Blocking here stopped
    // a legally required annulment for a reason that does not apply to it.
    setIsAnnulling(true); setAnnulError(null);
    try {
      // Task 12.5 (D2) — the client sends only the intent. The credit note is
      // built server-side from the invoice Siigo stamped (12.4).
      const idemKey = generateIdempotencyKey();
      const response = await retryWithBackoff(async () => {
        const { ok, data } = await apiRequest<{ id: string; cufe?: string; status?: string; observations?: string; error?: { code?: string; message?: string } }>("/api/credit-notes", {
          method: "POST",
          idempotencyKey: idemKey,
          body: { consultationId: annulTarget.consultationId, invoiceId: annulTarget.invoiceId, reason },
        });
        if (!ok) throw new SiigoApiError(data?.error?.code ?? "default", data?.error?.message ?? "Error al generar la nota crédito.");
        // A 2xx with an unparseable/empty body is a server bug, not "no credit
        // note was created" — must fail loudly, never silently return undefined
        // as if the annulment succeeded.
        if (data === null) throw new Error("Respuesta 2xx de /api/credit-notes sin cuerpo JSON válido.");
        return data;
      }, { maxRetries: 5, nonRetryableCodes: SERVER_RETRIED_CODES });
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
      updateHistory((prev) => applyAnnulmentToHistory(prev, server, local).history);
      if (server?.persisted === false) warnHistoryNotPersisted(`Nota crédito ${response.id}`);
      setAnnulTarget(null);
      showToast(annulmentToastMessage(response.id, annulTarget.invoiceId, creditNoteStatus));
      void loadCreditNoteQueue();
    } catch (error) { setAnnulError(translateSiigoError(error).message); } finally { setIsAnnulling(false); }
  }, [annulTarget, showToast, updateHistory, warnHistoryNotPersisted, history, loadCreditNoteQueue]);

  // C-19 — emit a PARTIAL credit note mirrored from Provet. One attempt, no
  // automatic retry: an ambiguous failure leaves the claim `unknown` on the
  // server, and a blind retry would only come back as "already claimed".
  const handlePartialCreditNoteConfirm = useCallback(async (reason: number, observations: string) => {
    if (!cnTarget) return;
    setCnSubmitting(true); setCnError(null);
    try {
      const payload = buildPartialPayloadFromQueueItem(cnTarget, {
        history,
        mapping: options.mapping,
        siigoProducts: options.siigoProducts,
        documentTypeId: await readCreditNoteDocumentTypeId(),
        reason,
        observations: observations || undefined,
      });
      const { ok, data } = await apiRequest<{ id?: string; cufe?: string; status?: string; error?: { message?: string } }>("/api/partial-credit-notes", {
        method: "POST",
        idempotencyKey: generateIdempotencyKey(),
        body: { provetCreditNoteId: cnTarget.provetCreditNoteId, payload },
      });
      if (!ok || !data?.id) {
        setCnError(data?.error?.message ?? "No se pudo emitir la nota crédito.");
        void loadCreditNoteQueue();
        return;
      }
      const server = parseHistoryResult(data);
      const entry = server?.entry
        ?? buildPartialCreditNoteEntry(data as { id: string; cufe?: string; status?: string }, cnTarget, history.find((e) => e.invoiceId === cnTarget.siigoInvoiceId), new Date());
      updateHistory((prev) => [...prev.filter((e) => e.invoiceId !== entry.invoiceId), entry]);
      if (server?.persisted === false) warnHistoryNotPersisted(`Nota crédito ${data.id}`);
      setCnTarget(null);
      showToast(`Nota crédito ${data.id} emitida (NC Provet #${cnTarget.provetCreditNoteId})`);
      void loadCreditNoteQueue();
    } catch (error) {
      setCnError(error instanceof Error ? error.message : "No se pudo emitir la nota crédito.");
    } finally {
      setCnSubmitting(false);
    }
  }, [cnTarget, history, options, updateHistory, warnHistoryNotPersisted, showToast, loadCreditNoteQueue]);

  const handleSubmit = useCallback(async (values: QuickEditFormValues) => {
    if (!selectedId) return;
    // Defense in depth: the drawer button is already disabled when !canEmit.
    if (!options.gate.canEmit) {
      setTranslatedError({ code: "mode_not_confirmed", message: EMISSION_GATE_MESSAGES[options.gate.reason] ?? "No se pudo confirmar el modo de emisión.", severity: "warning", quickAction: "none", retryable: true });
      return;
    }
    setIsSubmitting(true); setTranslatedError(null); setRetryAttempt(0);
    try {
      const payload = buildInvoicePayloadFromQuickEdit(mockConsultations, mockClients, mockPatients, selectedId, values, options, selectedDetail ?? undefined, { enforceTotalMatch: !values.netConfirmed });
      if (!payload) throw new Error("No se pudo construir el payload de factura.");
      // C-11 / D. Provet's own header total for this consultation, sent so the
      // server can check it against the lines without a Provet round-trip.
      // Thrown rather than defaulted: a missing value would silently disable
      // the server-side half of the guard.
      const expectedTotal = selectedDetail?.total;
      if (expectedTotal === undefined) throw new Error("No se pudo determinar el total de Provet para esta consulta.");
      const idemKey = generateIdempotencyKey();
      const { response, server } = await retryWithBackoff(async () => {
        const { ok, data } = await apiRequest<{ error?: { code?: string; message?: string } }>("/api/invoices", {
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
          body: { consultationId: selectedId, expectedTotal, payload, netConfirmed: values.netConfirmed, history: { formSnapshot: values, patientName: selectedDetail?.patientName } },
        });
        if (!ok) throw new SiigoApiError(data?.error?.code ?? "default", data?.error?.message ?? "Error al emitir la factura.");
        // siigoInvoiceResponseSchema.parse(null) already throws loudly on an
        // unparseable 2xx body — same fail-loud outcome as the original
        // `res.json()` throwing, just via Zod instead of a raw SyntaxError.
        return { response: siigoInvoiceResponseSchema.parse(data), server: parseHistoryResult(data) };
      }, { maxRetries: 5, nonRetryableCodes: SERVER_RETRIED_CODES, onRetry: (n) => setRetryAttempt(n) });
      const newEntry = server?.entry ?? toInvoiceHistoryEntry(response, selectedId, new Date(), values.paymentMethod, values, selectedDetail?.patientName);
      updateHistory((prev) => [...prev.filter((e) => e.invoiceId !== newEntry.invoiceId), newEntry]);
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
      if (response.status === "Accepted") { setSelectedId(null); showToast(`Factura ${number} generada con éxito · CUFE: ${response.cufe}`); }
      else if (response.status === "Rejected") { setTranslatedError({ code: "rejected", message: `La DIAN rechazó la factura ${number}. No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube.`, severity: "error", quickAction: "none", retryable: false }); }
      else {
        setSelectedId(null);
        showToast("Factura guardada como borrador en Siigo (pendiente de timbrar).");
      }
    } catch (error) {
      console.error("Invoice emission failed:", error);
      const te = translateSiigoError(error);
      setTranslatedError(te);
    } finally { setIsSubmitting(false); setRetryAttempt(0); }
  }, [selectedId, selectedDetail, options, showToast, updateHistory, warnHistoryNotPersisted, loadCreditNoteQueue, handleRefresh]);

  const handleClose = useCallback(() => { if (!isSubmitting) { setSelectedId(null); setTranslatedError(null); setRetryAttempt(0); } }, [isSubmitting]);
  const handleQuickAction = useCallback((action: QuickAction) => { if (action.startsWith("edit_")) setTranslatedError(null); }, []);

  const dianRejected = countDianRejected(history);

  return (
    <main className="flex h-full w-full flex-col bg-cool-grey">
      <NavBar />
      <div className="flex flex-1 flex-col gap-2 p-2">
        <nav className="flex gap-1 px-1">
          {TABS.map((t) => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)} className={`rounded-md px-3 py-1 text-sm font-semibold ${tab === t.id ? "bg-clinical-blue text-white" : "border border-grid-line text-muted hover:bg-cool-grey"}`}>{t.label}</button>
          ))}
        </nav>
        {dianRejected > 0 && (
          <div role="alert" className="flex items-center gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg px-3 py-2 text-sm font-semibold text-status-rejected-text">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{dianRejected === 1 ? "1 factura rechazada por la DIAN" : `${dianRejected} facturas rechazadas por la DIAN`}. Corríjalas y reenvíelas desde Siigo Nube; no las emita de nuevo aquí.</span>
          </div>
        )}
        <ErrorBanner error={historyWarning} retryAttempt={0} maxRetries={5} onQuickAction={handleQuickAction} onDismiss={() => setHistoryWarning(null)} />
        <ErrorBanner error={displayError} retryAttempt={retryAttempt} maxRetries={5} onQuickAction={handleQuickAction} onDismiss={handleDismissError} />
        {tab === "queue" ? (
          <>
          <CreditNoteQueuePanel data={cnQueue} isLoading={cnLoading} loadError={cnLoadError} onRefresh={() => void loadCreditNoteQueue()} onEmit={(item) => { setCnError(null); setCnTarget(item); }} />
          <ConsultationQueue rows={queueView.rows} hiddenInvoiced={queueView.hiddenInvoiced} stateUnverified={queueView.unverified && queueStateStatus !== null} isRefreshing={isRefreshing} isInitialLoading={isInitialLoading} disableActions={disableActions} onRefresh={handleRefreshConsultations} syncWindowDays={syncWindowDays} onInvoiceClick={(id) => setSelectedId(id)} />
          </>
        ) : (
          <InvoiceHistory entries={history} rows={rows} busyDownload={busyDownload} onDownload={handleDownload} onAnnul={handleAnnul} onViewSnapshot={setSnapshotTarget} onCheckDian={handleCheckDian} busyDianCheck={busyDianCheck} />
        )}
        <QuickEditDrawer detail={selectedDetail} isSubmitting={isSubmitting} errorMessage={translatedError?.message ?? null} errorDetail={translatedError?.detail ?? null} fallbackItemCode={options.fallbackItemCode} unmappedItems={unmappedItems} documentTypeId={options.documentTypeId} sellerId={options.sellerId} defaultCity={options.mapping?.defaultCity} defaultFiscalResponsibility={options.mapping?.defaultFiscalResponsibility} gate={options.gate} isRetryingMode={isRetryingMode} onRetryMode={handleRetryMode} onClose={handleClose} onSubmit={handleSubmit} lock={editLock} />
        <CreditNoteModal row={annulTarget} isSubmitting={isAnnulling} errorMessage={annulError} onClose={() => { if (!isAnnulling) setAnnulTarget(null); }} onConfirm={handleAnnulConfirm} />
        <PartialCreditNoteDrawer item={cnTarget} isSubmitting={cnSubmitting} errorMessage={cnError} onClose={() => { if (!cnSubmitting) setCnTarget(null); }} onConfirm={(reason, obs) => void handlePartialCreditNoteConfirm(reason, obs)} />
        <InvoiceSnapshotDrawer row={snapshotTarget} onClose={() => setSnapshotTarget(null)} />
        {toast && (
          <div className="fixed bottom-4 right-4 z-50 flex max-w-md items-center gap-2 rounded-md border border-status-accepted-border bg-status-accepted-bg px-3 py-2 text-sm font-semibold text-status-accepted-text">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="break-all">{toast}</span>
          </div>
        )}
      </div>
    </main>
  );
}