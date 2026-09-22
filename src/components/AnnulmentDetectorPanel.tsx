"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import {
  parseAnnulmentDetectorResponse,
  formatDetectedAge,
  type AnnulmentCandidateWire,
} from "@/mappers/annulmentDetectorAdmin";
import { apiRequest } from "@/services/apiClient";

/**
 * H-14 — read-only admin detector for a Provet-side annulment (credit note)
 * that has not yet been mirrored in Siigo/DIAN.
 *
 * Deliberately read-only: this is a DETECTOR, never an emitter (design
 * confirmed with Jean, `prompt_sesion_13.md`). There is no button here — a
 * row disappears once someone runs the existing credit-note flow, or marks
 * the local invoice `Annulled` by hand.
 *
 * All decisions (parsing, wording) live in `@/mappers/annulmentDetectorAdmin`
 * and `@/mappers/annulmentDetector`; this file only renders and calls fetch —
 * same split as `InvoiceClaimsPanel.tsx`.
 */

export function AnnulmentDetectorPanel() {
  const [candidates, setCandidates] = useState<AnnulmentCandidateWire[] | null>(null);
  const [syncWindowDays, setSyncWindowDays] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const { ok, status, data } = await apiRequest("/api/annulment-detector", { cache: "no-store" });
      if (!ok) {
        setCandidates(null);
        setLoadError(
          status === 403
            ? "Se requiere rol de administrador para ver las anulaciones sin reconciliar."
            : status === 502
              ? "No se pudo consultar Provet. La lista mostrada puede no estar completa."
              : "No se pudo consultar las anulaciones sin reconciliar.",
        );
        return;
      }
      const parsed = parseAnnulmentDetectorResponse(data);
      if (parsed === null) {
        setCandidates(null);
        setLoadError("El servidor devolvió una respuesta inesperada. No se muestra la lista para no dar una falsa tranquilidad.");
        return;
      }
      setCandidates(parsed.candidates);
      setSyncWindowDays(parsed.syncWindowDays);
    } catch {
      setCandidates(null);
      setLoadError("Error de red al consultar las anulaciones sin reconciliar.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="flex w-full max-w-md flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-3">
      <div className="flex items-center justify-between border-b border-grid-line pb-2">
        <h2 className="text-base font-semibold text-slate-text">Anulaciones sin reconciliar</h2>
        <button
          type="button"
          onClick={() => void load()}
          disabled={isLoading}
          className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-[11px] font-semibold text-slate-text hover:bg-cool-grey disabled:opacity-50"
          aria-label="Actualizar la lista de anulaciones sin reconciliar"
        >
          <RefreshCw className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`} /> Actualizar
        </button>
      </div>

      <p className="text-[11px] text-muted">
        Consultas con una nota crédito registrada en Provet cuya factura local todavía no está marcada
        Anulada{syncWindowDays !== null ? ` (ventana de ${syncWindowDays} días)` : ""}. Solo detecta — no emite
        ni anula nada. Resuélvalo emitiendo la nota crédito en Siigo o corrigiendo el estado local; la fila
        desaparece sola.
      </p>
      <p className="text-[11px] text-muted">
        Si la nota crédito de Provet es <strong>parcial</strong>, emítala desde «Notas crédito pendientes» en la cola.
        El botón Anular del historial es solo para la reversión <strong>total</strong>, y se niega si la factura ya
        tiene una nota crédito parcial.
      </p>

      {loadError && (
        <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg p-2 text-xs text-status-rejected-text" role="alert">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {isLoading && candidates === null && !loadError && (
        <div className="flex items-center gap-2 text-xs text-muted">
          <Loader2 className="h-3 w-3 animate-spin" /> Consultando…
        </div>
      )}

      {candidates !== null && candidates.length === 0 && (
        <p className="rounded-md border border-status-accepted-border bg-status-accepted-bg px-2 py-1.5 text-xs text-status-accepted-text">
          No hay anulaciones sin reconciliar.
        </p>
      )}

      {candidates !== null && candidates.length > 0 && (
        <ul className="flex flex-col gap-2">
          {candidates.map((c) => (
            <li
              key={`${c.consultationId}-${c.provetCreditNoteId}`}
              className="flex flex-col gap-1 rounded-md border border-status-draft-border bg-status-draft-bg p-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-slate-text" title={c.consultationId}>
                  consulta #{c.consultationId}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-status-draft-border bg-pure-white px-2 py-0.5 text-2xs font-semibold text-status-draft-text">
                  <ShieldAlert className="h-3 w-3" /> Sin reconciliar
                </span>
              </div>
              <p className="text-2xs text-muted">
                factura #{c.localInvoiceId} · NC #{c.provetCreditNoteId} en Provet
              </p>
              <p className="text-2xs text-muted">Detectada {formatDetectedAge(c.detectedAt)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
