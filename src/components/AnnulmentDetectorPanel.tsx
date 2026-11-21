"use client";

import { PanelSkeleton } from "@/components/ui/PanelSkeleton";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, RefreshCw } from "lucide-react";
import { parseAnnulmentDetectorResponse, formatDetectedAge, type AnnulmentCandidateWire } from "@/mappers/annulmentDetectorAdmin";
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
  WhatToDo,
  panelFailure,
  type PanelFailure,
} from "@/components/ui/AdminPanel";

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
 * T14 14.18b (AD-08): «Facturas revertidas en Provet y vigentes aquí»; solo presentación.
 */

const alertIcon = "mt-0.5 h-4 w-4 shrink-0";

export function AnnulmentDetectorPanel() {
  const [candidates, setCandidates] = useState<AnnulmentCandidateWire[] | null>(null);
  const [syncWindowDays, setSyncWindowDays] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [failure, setFailure] = useState<PanelFailure | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setFailure(null);
    try {
      const { ok, status, data } = await apiRequest("/api/annulment-detector", { cache: "no-store" });
      if (!ok) {
        setCandidates(null);
        setFailure(
          panelFailure(status, {
            title: status === 502 ? "No se pudo consultar Provet" : "No se pudo leer la lista",
            text: "No sabemos si hay facturas por anular. Pulse «Actualizar» en un minuto; si sigue igual, avise al área que corresponde.",
          }),
        );
        return;
      }
      const parsed = parseAnnulmentDetectorResponse(data);
      if (parsed === null) {
        setCandidates(null);
        setFailure({
          kind: "error",
          title: "El servidor devolvió una respuesta inesperada",
          text: "No se muestra la lista para no dar una falsa tranquilidad. Pulse «Actualizar» en un minuto.",
        });
        return;
      }
      setCandidates(parsed.candidates);
      setSyncWindowDays(parsed.syncWindowDays);
    } catch {
      setCandidates(null);
      setFailure({ kind: "error", title: "No se pudo leer la lista", text: "Error de red. No sabemos si hay facturas por anular; revise la conexión y pulse «Actualizar»." });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <PanelCard
      title="Facturas revertidas en Provet y vigentes aquí"
      badge={
        candidates !== null && candidates.length > 0 ? (
          <Badge tone="warn" icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}>
            {candidates.length}
          </Badge>
        ) : undefined
      }
      actions={
        <Button size="sm" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} aria-hidden="true" /> Actualizar
        </Button>
      }
    >
      <PanelPurpose>
        avisar cuando alguien registró en Provet una devolución de una consulta cuya factura sigue vigente aquí
        {syncWindowDays !== null ? ` (últimos ${syncWindowDays} días)` : ""}. Solo avisa, no emite ni anula nada. El aviso desaparece cuando se anula la factura.
      </PanelPurpose>

      <Alert tone="info" icon={<Info className={alertIcon} aria-hidden="true" />} title="Devoluciones parciales">
        Si la devolución de Provet es <b>parcial</b>, emítala desde la pestaña «Notas crédito». «Anular» del historial es solo para devoluciones <b>totales</b>, y
        no funciona si la factura ya tiene una nota crédito parcial.
      </Alert>

      {failure && (
        <PanelFailureAlert
          failure={failure}
          sessionText="Vuelva a entrar para ver esta lista; no se perdió nada."
          forbiddenText="Si necesita revisar estas facturas, pídaselo al área que corresponde."
        />
      )}

      {isLoading && candidates === null && !failure && (
        <PanelSkeleton rows={4} label="Consultando Provet…" />
      )}

      {candidates !== null && candidates.length === 0 && (
        <Alert tone="ok" icon={<CheckCircle2 className={alertIcon} aria-hidden="true" />} title="No hay facturas por anular">
          Ninguna devolución de Provet tiene una factura vigente aquí.
        </Alert>
      )}

      {candidates !== null && candidates.length > 0 && (
        <PanelList label="Facturas por anular">
          {candidates.map((c) => (
            <PanelItem key={`${c.consultationId}-${c.provetCreditNoteId}`} tone="warn">
              <PanelItemHead
                who={documentRefTitle(c.consultationId)}
                detail="· la factura sigue vigente aquí"
                end={
                  <Badge tone="warn" icon={<AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />}>
                    Falta anular
                  </Badge>
                }
              />
              <PanelMeta>
                Provet registró la devolución #{c.provetCreditNoteId} · detectada {formatDetectedAge(c.detectedAt)}
              </PanelMeta>
              <WhatToDo>
                anúlela desde el historial (botón «Anular»). Si ya la anuló en Siigo Nube, el aviso se va solo en la próxima revisión.
              </WhatToDo>
            </PanelItem>
          ))}
        </PanelList>
      )}
    </PanelCard>
  );
}
