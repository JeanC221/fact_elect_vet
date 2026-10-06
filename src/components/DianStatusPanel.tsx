"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { DianDocList as DocList, box, TONE } from "@/components/DianDocList";
import { loadDianPanel, type DianPanelData } from "@/services/dianPanelLoad";

/**
 * Task 11.13 — admin «Estado DIAN» (§10.1-F). Read-only, 0 Siigo calls: the
 * reads are in `@/services/dianPanelLoad`, the sections in
 * `@/mappers/dianStatusPanel`; this only renders.
 * A source that fails is named in a warning, never shown as «nothing pending».
 */

export function DianStatusPanel() {
  const [data, setData] = useState<DianPanelData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = (seq.current += 1);
    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await loadDianPanel();
      if (mine !== seq.current) return; // a newer load owns the panel
      setData(loaded);
      if (!loaded) setLoadError("No se pudo leer el historial de facturas. No se muestra el estado DIAN para no dar una falsa tranquilidad.");
    } catch {
      if (mine !== seq.current) return;
      setData(null);
      setLoadError("No se pudo armar el estado DIAN con los datos recibidos.");
    } finally {
      if (mine === seq.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const v = data?.view;
  const empty = data?.complete && v && !v.rejected.length && !v.draftPending.length && !v.noResponse.length && !v.blocked.length && !v.anomalies.length;

  return (
    <section className="flex w-full max-w-md flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-3">
      <div className="flex items-center justify-between border-b border-grid-line pb-2">
        <h2 className="text-base font-semibold text-slate-text">Estado DIAN</h2>
        <button
          type="button"
          onClick={() => void load()}
          disabled={isLoading}
          className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-[11px] font-semibold text-slate-text hover:bg-cool-grey disabled:opacity-50"
        >
          {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Actualizar
        </button>
      </div>

      <p className="text-[11px] text-muted">
        Documentos que la DIAN rechazó o aún no responde, según la última consulta automática (cada hora). Solo lectura:
        un rechazo se corrige y reenvía en Siigo Nube.
      </p>

      {loadError && (
        <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg p-2 text-xs text-status-rejected-text" role="alert">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {data?.notices.map((n) => (
        <p key={n.text} role="status" className={`rounded-md border px-2 py-1.5 text-xs ${n.tone === "bad" ? "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text" : "border-status-draft-border bg-status-draft-bg text-status-draft-text"}`}>
          {n.text}
        </p>
      ))}

      {empty && (
        <p className="rounded-md border border-status-accepted-border bg-status-accepted-bg px-2 py-1.5 text-xs text-status-accepted-text">
          Sin documentos pendientes ni rechazados por la DIAN.
        </p>
      )}

      {v && <DocList title="Rechazadas por la DIAN" rows={v.rejected} tone="rejected" />}
      {v && <DocList title="Sin respuesta DIAN (más de 72 h, ya no se consulta sola)" rows={v.noResponse} tone="rejected" />}
      {v && <DocList title="Enviadas, en espera de la DIAN (más de 1 h)" rows={v.draftPending} tone="draft" />}

      {v && v.blocked.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className={`text-xs font-semibold ${TONE.rejected.title}`}>Bloqueos por NC sin aceptar ({v.blocked.length})</h3>
          {v.blocked.map((b) => (
            <p key={b.key} className={`${box} ${TONE.rejected.row} text-2xs text-slate-text`}>
              {b.text}
              {b.outOfLease && <span className="font-semibold"> · La consulta automática ya no la revisa: resuélvala en Siigo Nube.</span>}
            </p>
          ))}
        </div>
      )}

      {v && v.anomalies.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className={`text-xs font-semibold ${TONE.rejected.title}`}>Anomalías de NC ({v.anomalies.length})</h3>
          {v.anomalies.map((a) => (
            <p key={`${a.documentId}|${a.code}`} className={`${box} ${TONE.rejected.row} text-2xs text-slate-text`}>
              <span className="font-semibold">NC {a.documentId}</span> · {a.text} ({a.seen}{a.times > 1 ? `, ${a.times} lecturas` : ""})
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
