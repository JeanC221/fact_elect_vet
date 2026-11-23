"use client";

import { PanelSkeleton } from "@/components/ui/PanelSkeleton";
import { useCallback, useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, Loader2, OctagonX, Search } from "lucide-react";
import {
  parseStalePendingResponse, describeProvetInvoice, describeOpenClaim, formatConsultationAge, stalePendingErrorMessage, type StalePendingResponse,
} from "@/mappers/stalePendingAdmin";
import { apiRequest } from "@/services/apiClient";
import { documentRefTitle } from "@/mappers/documentNumberView";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  PanelCard,
  PanelFailureAlert,
  PanelItem,
  PanelItemHead,
  PanelList,
  PanelMeta,
  PanelPurpose,
  PanelSub,
  RawMessage,
  WhatToDo,
  panelFailure,
  type PanelFailure,
} from "@/components/ui/AdminPanel";

/**
 * Task 2.18 — consultations that left the queue's sync window without a DIAN
 * document. ON DEMAND only: nothing loads until the admin presses the button
 * (no polling, no mount fetch — one load reads ~30 days of Provet). Read-only:
 * a row disappears once the consultation is emitted from the queue's flow.
 * Decisions live in `@/mappers/stalePending` and `@/mappers/stalePendingAdmin`.
 * T14 14.18b (AD-09): solo presentación; el mensaje de Siigo va textual y envuelto.
 */

const icon = "h-4 w-4 shrink-0";
const alertIcon = "mt-0.5 h-4 w-4 shrink-0";

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function StalePendingPanel() {
  const [data, setData] = useState<StalePendingResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [failure, setFailure] = useState<PanelFailure | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setFailure(null);
    try {
      const { ok, status, data: body } = await apiRequest("/api/stale-pending", { cache: "no-store" });
      if (!ok) {
        setData(null);
        setFailure(
          panelFailure(status, {
            title: status === 502 ? "No se pudo consultar Provet" : "No se pudieron buscar los pendientes antiguos",
            text: `${stalePendingErrorMessage(status)} Pulse «Buscar» de nuevo en un minuto.`,
          }),
        );
        return;
      }
      const parsed = parseStalePendingResponse(body);
      if (parsed === null) {
        setData(null);
        setFailure({
          kind: "error",
          title: "El servidor devolvió una respuesta inesperada",
          text: "No se muestra la lista para no dar una falsa tranquilidad. Pulse «Buscar» para intentar de nuevo.",
        });
        return;
      }
      setData(parsed);
    } catch {
      setData(null);
      setFailure({ kind: "error", title: "No se pudieron buscar los pendientes antiguos", text: "Error de red al consultar los pendientes antiguos. Revise la conexión y pulse «Buscar»." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  return (
    <PanelCard
      title="Pendientes antiguos"
      actions={
        <Button size="sm" onClick={() => void load()} disabled={isLoading}>
          {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Search className="h-3.5 w-3.5" aria-hidden="true" />} Buscar
        </Button>
      }
    >
      <PanelPurpose>
        encontrar consultas {data ? `de hace más de ${data.meta.syncWindowDays} días ` : "antiguas "}que ya no están en la cola y nunca se facturaron desde esta app. Solo consulta; no emite ni desbloquea nada. Puede tardar un minuto.
      </PanelPurpose>

      {failure && (
        <PanelFailureAlert
          failure={failure}
          sessionText="Vuelva a entrar para buscar; no se emitió ni se desbloqueó nada."
          forbiddenText="Si necesita revisar estos pendientes, pídaselo al área que corresponde."
        />
      )}

      {isLoading && !data && !failure && (
        <PanelSkeleton rows={4} label="Buscando en Provet… puede tardar un minuto." />
      )}

      {data && (
        <PanelMeta>
          Se revisaron {data.meta.provetConsultations} consultas de Provet, de hace {data.meta.syncWindowDays} a {data.meta.syncWindowDays + data.meta.rangeDays} días.
        </PanelMeta>
      )}

      {data && data.stale.length === 0 && data.openClaims.length === 0 && (
        <Alert tone="ok" icon={<CheckCircle2 className={alertIcon} aria-hidden="true" />} title="No hay pendientes antiguos">
          No hay consultas sin facturar en este rango.
        </Alert>
      )}

      {data && data.openClaims.length > 0 && (
        <>
          <PanelSub tone="err" icon={<OctagonX className={icon} aria-hidden="true" />}>
            Emisión sin confirmar ({data.openClaims.length})
          </PanelSub>
          <PanelList label="Emisión sin confirmar">
            {data.openClaims.map((r) => (
              <PanelItem key={r.consultationId} tone="err">
                <PanelItemHead
                  who={documentRefTitle(r.consultationId)}
                  detail={`· ${describeProvetInvoice(r)}`}
                  end={
                    <Badge tone="err" icon={<HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />}>
                      {sentence(describeOpenClaim(r.claimStatus))}
                    </Badge>
                  }
                />
                <PanelMeta>iniciada {formatConsultationAge(r.claimedAt)}</PanelMeta>
                {r.lastError && <RawMessage label="Mensaje de Siigo (textual)">{r.lastError}</RawMessage>}
                <WhatToDo>busque la factura en Siigo Nube y resuelva el bloqueo en «Emisiones bloqueadas», más arriba en esta página.</WhatToDo>
              </PanelItem>
            ))}
          </PanelList>
        </>
      )}

      {data && data.stale.length > 0 && (
        <>
          <PanelSub tone="warn" icon={<AlertTriangle className={icon} aria-hidden="true" />}>
            Nunca facturadas desde esta app ({data.stale.length})
          </PanelSub>
          <PanelList label="Nunca facturadas desde esta app">
            {data.stale.map((r) => (
              <PanelItem key={r.consultationId} tone="warn">
                <PanelItemHead
                  who={documentRefTitle(r.consultationId)}
                  detail={`· ${describeProvetInvoice(r)}${r.finished ? "" : " · sin finalizar en Provet"}${r.claimStatus === "annulled" ? " · factura DIAN anterior anulada" : ""}`}
                  end={<span className="text-xs text-muted">creada {formatConsultationAge(r.created)}</span>}
                />
              </PanelItem>
            ))}
          </PanelList>
        </>
      )}
    </PanelCard>
  );
}
