"use client";

import { useCallback, useState } from "react";
import { AlertTriangle, Loader2, Search } from "lucide-react";
import {
  parseStalePendingResponse,
  describeProvetInvoice,
  describeOpenClaim,
  formatConsultationAge,
  stalePendingErrorMessage,
  type StalePendingResponse,
} from "@/mappers/stalePendingAdmin";
import { apiRequest } from "@/services/apiClient";

/**
 * Task 2.18 — consultations that left the queue's sync window without a DIAN
 * document. ON DEMAND only: nothing loads until the admin presses the button
 * (no polling, no mount fetch — one load reads ~30 days of Provet). Read-only:
 * a row disappears once the consultation is emitted from the queue's flow.
 * Decisions live in `@/mappers/stalePending` and `@/mappers/stalePendingAdmin`.
 */

const rowClass = "flex flex-col gap-0.5 rounded-md border p-2";

export function StalePendingPanel() {
  const [data, setData] = useState<StalePendingResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const { ok, status, data: body } = await apiRequest("/api/stale-pending", { cache: "no-store" });
      if (!ok) {
        setData(null);
        setLoadError(stalePendingErrorMessage(status));
        return;
      }
      const parsed = parseStalePendingResponse(body);
      if (parsed === null) {
        setData(null);
        setLoadError("El servidor devolvió una respuesta inesperada. No se muestra la lista para no dar una falsa tranquilidad.");
        return;
      }
      setData(parsed);
    } catch {
      setData(null);
      setLoadError("Error de red al consultar los pendientes antiguos.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  return (
    <section className="flex w-full max-w-md flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-3">
      <div className="flex items-center justify-between border-b border-grid-line pb-2">
        <h2 className="text-base font-semibold text-slate-text">Pendientes antiguos</h2>
        <button
          type="button"
          onClick={() => void load()}
          disabled={isLoading}
          className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-[11px] font-semibold text-slate-text hover:bg-cool-grey disabled:opacity-50"
        >
          {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />} Buscar
        </button>
      </div>

      <p className="text-[11px] text-muted">
        Consultas que ya salieron de la cola (más antiguas que la ventana de sincronización) y no tienen documento
        DIAN emitido por esta aplicación. Solo consulta — no emite ni libera nada. Puede tardar.
      </p>

      {loadError && (
        <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg p-2 text-xs text-status-rejected-text" role="alert">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {data && (
        <p className="text-2xs text-muted">
          Rango: modificadas entre hace {data.meta.syncWindowDays + data.meta.rangeDays} y {data.meta.syncWindowDays} días ·{" "}
          {data.meta.provetConsultations} consultas revisadas en Provet.
        </p>
      )}

      {data && data.stale.length === 0 && data.openClaims.length === 0 && (
        <p className="rounded-md border border-status-accepted-border bg-status-accepted-bg px-2 py-1.5 text-xs text-status-accepted-text">
          No hay pendientes antiguos en el rango.
        </p>
      )}

      {data && data.openClaims.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-status-rejected-text">
            Emisión sin confirmar ({data.openClaims.length}) — verifique en Siigo y en «Emisiones bloqueadas»
          </h3>
          {data.openClaims.map((r) => (
            <div key={r.consultationId} className={`${rowClass} border-status-rejected-border bg-status-rejected-bg`}>
              <span className="text-xs font-semibold text-slate-text">consulta #{r.consultationId}</span>
              <span className="text-2xs text-muted">
                {describeOpenClaim(r.claimStatus)} {formatConsultationAge(r.claimedAt)} · {describeProvetInvoice(r)}
              </span>
              {r.lastError && <span className="text-2xs text-muted">{r.lastError}</span>}
            </div>
          ))}
        </div>
      )}

      {data && data.stale.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-status-draft-text">Sin documento DIAN ({data.stale.length})</h3>
          {data.stale.map((r) => (
            <div key={r.consultationId} className={`${rowClass} border-status-draft-border bg-status-draft-bg`}>
              <span className="text-xs font-semibold text-slate-text">
                consulta #{r.consultationId} · creada {formatConsultationAge(r.created)}
              </span>
              <span className="text-2xs text-muted">
                {describeProvetInvoice(r)}
                {r.finished ? "" : " · no finalizada en Provet"}
                {r.claimStatus === "annulled" ? " · factura DIAN anterior anulada" : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
