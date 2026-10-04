"use client";

import { useCallback, useState } from "react";
import { AlertTriangle, Loader2, Search, Wrench } from "lucide-react";
import {
  parseHistoryOrphansResponse,
  describeOrphan,
  historyOrphansErrorMessage,
  interpretRepairResponse,
  type HistoryOrphanWire,
  type RepairResult,
} from "@/mappers/historyRepairAdmin";
import { apiRequest } from "@/services/apiClient";

/**
 * Task 4.8 — stamped documents (DIAN) whose history row was never written
 * (`docs/AUDIT_REPORT.md` §6.2-C). ON DEMAND only: nothing loads until the admin
 * presses the button. Each repair is one Siigo read + one row, idempotent
 * server-side (task 4.7), so no confirmation step. Decisions live in
 * `@/mappers/historyRepairAdmin`; access is enforced by `requireAdmin` and
 * `ADMIN_ONLY_RULES`, not by hiding this component.
 */

const TONE: Record<RepairResult["tone"], string> = {
  ok: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text",
  warn: "border-status-draft-border bg-status-draft-bg text-status-draft-text",
  bad: "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text",
};

export function HistoryRepairPanel() {
  const [orphans, setOrphans] = useState<HistoryOrphanWire[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [repairingId, setRepairingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, RepairResult>>({});

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    setResults({});
    try {
      const { ok, status, data } = await apiRequest("/api/invoice-history/repair", { cache: "no-store" });
      const parsed = ok ? parseHistoryOrphansResponse(data) : null;
      setOrphans(parsed);
      if (!ok) setLoadError(historyOrphansErrorMessage(status));
      else if (parsed === null)
        setLoadError("El servidor devolvió una respuesta inesperada. No se muestra la lista para no dar una falsa tranquilidad.");
    } catch {
      setOrphans(null);
      setLoadError("Error de red al consultar los documentos sin historial.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const repair = useCallback(async (documentId: string) => {
    setRepairingId(documentId);
    let result: RepairResult;
    try {
      const { status, data } = await apiRequest("/api/invoice-history/repair", { method: "POST", body: { documentId } });
      result = interpretRepairResponse(status, data);
    } catch {
      result = { tone: "bad", message: "Error de red al reparar. Actualice la lista para ver el estado real." };
    }
    setResults((prev) => ({ ...prev, [documentId]: result }));
    setRepairingId(null);
  }, []);

  return (
    <section className="flex w-full max-w-md flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-3">
      <div className="flex items-center justify-between border-b border-grid-line pb-2">
        <h2 className="text-base font-semibold text-slate-text">Reparar historial</h2>
        <button
          type="button"
          onClick={() => void load()}
          disabled={isLoading || repairingId !== null}
          className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-[11px] font-semibold text-slate-text hover:bg-cool-grey disabled:opacity-50"
        >
          {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />} Buscar
        </button>
      </div>

      <p className="text-[11px] text-muted">
        Facturas y notas crédito ya emitidas ante la DIAN que no quedaron en el historial. Reparar lee el documento
        en Siigo y escribe su fila; no emite ni anula nada.
      </p>

      {loadError && (
        <div className={`flex items-start gap-2 rounded-md border p-2 text-xs ${TONE.bad}`} role="alert">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {orphans && orphans.length === 0 && (
        <p className={`rounded-md border px-2 py-1.5 text-xs ${TONE.ok}`}>Sin huérfanos: todos los documentos emitidos están en el historial.</p>
      )}

      {orphans && orphans.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-status-draft-text">Sin fila en el historial ({orphans.length})</h3>
          {orphans.map((o) => {
            const result = results[o.documentId];
            const done = result?.tone === "ok";
            return (
              <div key={o.documentId} className="flex flex-col gap-1 rounded-md border border-status-draft-border bg-status-draft-bg p-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="break-all text-xs font-semibold text-slate-text">Siigo {o.documentId}</span>
                    <span className="text-2xs text-muted">{describeOrphan(o)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void repair(o.documentId)}
                    disabled={done || repairingId !== null || isLoading}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-clinical-blue px-2 py-1 text-[11px] font-semibold text-pure-white hover:bg-clinical-blue-hover disabled:opacity-50"
                  >
                    {repairingId === o.documentId ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wrench className="h-3 w-3" />}
                    Reparar historial
                  </button>
                </div>
                {result && (
                  <p className={`rounded-md border px-2 py-1 text-2xs ${TONE[result.tone]}`} role={result.tone === "ok" ? "status" : "alert"}>
                    {result.message}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
