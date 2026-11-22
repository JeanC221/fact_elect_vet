"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import type { ExternalInvoiceMatch } from "@/schemas/invoiceRequest";
import { apiRequest } from "@/services/apiClient";
import { advanceEmissionHolds, type TranslatedError } from "@/services/errorTranslator";
import { emissionToast, gateRefusal, submitEmission, type CustomerRefInput, type EmissionSettings, type EmissionTarget } from "@/services/invoiceEmissionClient";
import { generateIdempotencyKey } from "@/services/siigoApi";
import type { ToastTone } from "@/components/ui/Toast";

/**
 * Plan D · D3 (`docs/PLAN_FACTURAR_DIRECTO.md` §1.1, §3) — React state of an invoice emission over
 * `submitEmission`, moved out of `page.tsx` with the same effects: one emission per tab, the error lives
 * here (not in the drawer, so it survives the drawer's reset), F.8 keeps its target (a direct re-send stays
 * direct), and the M.4 holds are per consultation, shared by the drawer and the direct path.
 */

export interface UseInvoiceEmissionParams {
  settings: EmissionSettings;
  /** Completed Provet polls with a verified queueState: each one advances the M.4 holds. */
  verifiedPollSeq: number;
  showToast: (title: string, tone?: ToastTone, detail?: string) => void;
  reloadHistory: () => unknown;
  reloadCreditNotes: () => unknown;
  refreshQueue: () => unknown;
  warnHistoryNotPersisted: (documentLabel: string) => void;
  /** Accepted, or sent and waiting for the DIAN: the drawer of that consultation may close. */
  onDone: (consultationId: string) => void;
}

export interface ExternalMatchState {
  target: EmissionTarget;
  values: QuickEditFormValues; customerRef?: CustomerRefInput | null; // CE5: the F.8 re-send builds the body the first send did
  matches: ExternalInvoiceMatch[];
}

export function useInvoiceEmission(p: UseInvoiceEmissionParams) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [emittingId, setEmittingId] = useState<string | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [error, setError] = useState<TranslatedError | null>(null);
  // F.8 — the live Siigo search found hand-made FVs: the form values wait for «Emitir de todos modos».
  const [externalMatch, setExternalMatch] = useState<ExternalMatchState | null>(null);
  // M.4 — consultations whose emission ended without a known outcome (id → verified polls seen since).
  // «Emitir Factura» stays off for them until `advanceEmissionHolds` lets them go.
  const [emissionHolds, setEmissionHolds] = useState<ReadonlyMap<string, number>>(() => new Map());
  // §3 — React's `isSubmitting` is not synchronous: a double click must still send once.
  const inFlight = useRef(false);

  // M.4 — only a completed Provet poll with a verified queueState counts toward releasing a hold (the light poll never does).
  const lastPollSeq = useRef(p.verifiedPollSeq);
  useEffect(() => {
    if (p.verifiedPollSeq === lastPollSeq.current) return;
    lastPollSeq.current = p.verifiedPollSeq;
    setEmissionHolds(advanceEmissionHolds);
  }, [p.verifiedPollSeq]);

  // The page's callbacks change identity on every render; read the latest ones so `submit` stays stable.
  const latest = useRef(p);
  useEffect(() => { latest.current = p; });
  const submit = useCallback(async (target: EmissionTarget, values: QuickEditFormValues, confirmedExternalMatches?: string[], customerRef?: CustomerRefInput | null) => {
    if (inFlight.current) return;
    const { settings, showToast, reloadHistory, reloadCreditNotes, refreshQueue, warnHistoryNotPersisted, onDone } = latest.current;
    // A closed gate changes nothing but the error (as before D3: no «enviando», no paused polls).
    const refused = gateRefusal(settings);
    if (refused?.kind === "not_sent") { setExternalMatch(null); setError(refused.error); return; }
    inFlight.current = true;
    setIsSubmitting(true); setEmittingId(target.consultationId); setError(null); setRetryAttempt(0);
    try {
      const out = await submitEmission({ request: apiRequest, newKey: generateIdempotencyKey, onRetry: setRetryAttempt }, target, values, { settings, confirmedExternalMatches, ...(customerRef ? { customerRef } : {}) });
      if (out.kind === "external_match") { setExternalMatch({ target, values, customerRef, matches: out.matches }); return; }
      setExternalMatch(null);
      if (out.kind === "not_sent") { setError(out.error); return; }
      if (out.kind === "held" || out.kind === "failed") {
        console.error("Invoice emission failed:", out.cause);
        setError(out.error);
        // M.4 — the invoice may exist (or another puesto holds the claim): the queue is read again at once.
        if (out.kind === "held") {
          setEmissionHolds((prev) => new Map(prev).set(target.consultationId, 0));
          void refreshQueue();
          void reloadHistory();
        }
        return;
      }
      const { response, server } = out;
      void reloadHistory();
      if (server?.persisted === false) warnHistoryNotPersisted(`Factura ${response.number ?? response.id} (CUFE ${response.cufe || "pendiente"})`);
      // C-19 — a consultation with a partial credit note just got its invoice: its credit note may now be ready.
      void reloadCreditNotes();
      // 5.7/5.9 — the server's per-row state is the queue's only filter: the row just emitted (or rejected)
      // leaves the list at once instead of staying billable until the next poll.
      void refreshQueue();
      if (out.kind === "rejected") { setError(out.error); return; }
      onDone(target.consultationId);
      const t = emissionToast({ kind: out.kind, number: response.number ?? response.id }, target.detail);
      showToast(t.title, t.tone, t.detail);
    } finally {
      inFlight.current = false;
      setIsSubmitting(false); setEmittingId(null); setRetryAttempt(0);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  const clearExternalMatch = useCallback(() => setExternalMatch(null), []);
  /** The drawer closed: forget its error, retry counter and pending F.8. */
  const reset = useCallback(() => { setError(null); setRetryAttempt(0); setExternalMatch(null); }, []);

  return { isSubmitting, emittingId, retryAttempt, error, externalMatch, emissionHolds, submit, clearError, clearExternalMatch, reset };
}
