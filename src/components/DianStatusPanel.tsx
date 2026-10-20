"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2, OctagonX, RefreshCw } from "lucide-react";
import { DianDocList as DocList } from "@/components/DianDocList";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { PanelCard, PanelItem, PanelList, PanelPurpose, PanelSub, SessionExpiredAlert } from "@/components/ui/AdminPanel";
import { loadDianPanel, type DianPanelData } from "@/services/dianPanelLoad";
import { onSessionExpired } from "@/services/apiClient";

/**
 * Task 11.13 — admin «Estado DIAN» (§10.1-F). Read-only, 0 Siigo calls: the
 * reads are in `@/services/dianPanelLoad`, the sections in
 * `@/mappers/dianStatusPanel`; this only renders.
 * A source that fails is named in a warning, never shown as «nothing pending».
 * T14 14.18a (AD-01/AD-02): sesión vencida distinta de «no se pudo leer»; solo presentación.
 */

const icon = "h-4 w-4 shrink-0";
const alertIcon = "mt-0.5 h-4 w-4 shrink-0";

const timeFormat = new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" });

export function DianStatusPanel() {
  const [data, setData] = useState<DianPanelData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = (seq.current += 1);
    setIsLoading(true);
    setLoadError(null);
    setSessionExpired(false);
    // `loadDianPanel` answers null for any unreadable source; the 401 is only visible through the client's event.
    let saw401 = false;
    const stopListening = onSessionExpired(() => {
      saw401 = true;
    });
    try {
      const loaded = await loadDianPanel();
      if (mine !== seq.current) return; // a newer load owns the panel
      setData(loaded);
      if (loaded) setLoadedAt(new Date());
      else if (saw401) setSessionExpired(true);
      else setLoadError("No se pudo leer el historial de facturas");
    } catch {
      if (mine !== seq.current) return;
      setData(null);
      if (saw401) setSessionExpired(true);
      else setLoadError("No se pudo armar el estado DIAN con los datos recibidos");
    } finally {
      stopListening();
      if (mine === seq.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const v = data?.view;
  const empty = data?.complete && v && !v.rejected.length && !v.draftPending.length && !v.noResponse.length && !v.blocked.length && !v.anomalies.length;

  return (
    <PanelCard
      title="Estado DIAN"
      meta={loadedAt && !loadError && !sessionExpired ? `Consultado a las ${timeFormat.format(loadedAt)}` : undefined}
      actions={
        <Button size="sm" onClick={() => void load()} disabled={isLoading}>
          {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />} Actualizar
        </Button>
      }
    >
      <PanelPurpose>
        ver los documentos que la DIAN rechazó o todavía no responde. Aquí solo se mira; un rechazo se corrige y reenvía en Siigo Nube.
      </PanelPurpose>

      {isLoading && !data && !loadError && !sessionExpired && (
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Consultando el historial…
        </div>
      )}

      {sessionExpired && <SessionExpiredAlert />}

      {loadError && (
        <Alert tone="err" icon={<OctagonX className={alertIcon} aria-hidden="true" />} title={loadError}>
          Por eso no se muestra el estado DIAN: una lista a medias podría parecer «todo bien». Pulse «Actualizar» en un minuto; si sigue igual, avise a soporte técnico.
        </Alert>
      )}

      {data?.notices.map((n) => (
        <Alert key={n.text} tone={n.tone === "bad" ? "err" : "warn"} icon={<AlertTriangle className={alertIcon} aria-hidden="true" />} title={n.text} />
      ))}

      {empty && (
        <Alert tone="ok" icon={<CheckCircle2 className={alertIcon} aria-hidden="true" />} title="Todo al día con la DIAN">
          No hay documentos rechazados ni esperando respuesta.
        </Alert>
      )}

      {v && (
        <DocList
          title="Rechazados por la DIAN"
          icon={<OctagonX className={icon} aria-hidden="true" />}
          rows={v.rejected}
          tone="err"
          action="corrija el documento en Siigo Nube y reenvíelo desde allí. No lo emita de nuevo en esta app."
        />
      )}
      {v && (
        <DocList
          title="Sin respuesta de la DIAN en 72 h · la app ya no pregunta sola"
          icon={<Clock className={icon} aria-hidden="true" />}
          rows={v.noResponse}
          tone="warn"
          action="ábralo en Siigo Nube y revise su estado ante la DIAN."
        />
      )}
      {v && <DocList title="Enviados, esperando a la DIAN hace más de 1 h" icon={<Clock className={icon} aria-hidden="true" />} rows={v.draftPending} tone="neutral" />}

      {v && v.blocked.length > 0 && (
        <>
          <PanelSub tone="err" icon={<OctagonX className={icon} aria-hidden="true" />}>
            Bloqueos por nota crédito sin aceptar ({v.blocked.length})
          </PanelSub>
          <PanelList label="Bloqueos por nota crédito sin aceptar">
            {v.blocked.map((b) => (
              <PanelItem key={b.key} tone="err">
                <span>{b.text}</span>
                {b.outOfLease && <span className="text-xs font-semibold">La consulta automática ya no la revisa: resuélvala en Siigo Nube.</span>}
              </PanelItem>
            ))}
          </PanelList>
        </>
      )}

      {v && v.anomalies.length > 0 && (
        <>
          <PanelSub tone="err" icon={<OctagonX className={icon} aria-hidden="true" />}>
            Anomalías de notas crédito ({v.anomalies.length})
          </PanelSub>
          <PanelList label="Anomalías de notas crédito">
            {v.anomalies.map((a) => (
              <PanelItem key={`${a.documentId}|${a.code}`} tone="err">
                <span>
                  <span className="font-semibold">Nota crédito {a.documentId}</span> · {a.text} ({a.seen}
                  {a.times > 1 ? `, ${a.times} lecturas` : ""})
                </span>
              </PanelItem>
            ))}
          </PanelList>
        </>
      )}
    </PanelCard>
  );
}
