"use client";

import { useCallback, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, OctagonX, Search } from "lucide-react";
import {
  parseHistoryOrphansResponse,
  historyOrphansErrorMessage,
  interpretRepairResponse,
  type HistoryOrphanWire,
  type RepairResult,
} from "@/mappers/historyRepairAdmin";
import { formatClaimAge } from "@/mappers/invoiceClaimsAdmin";
import { apiRequest } from "@/services/apiClient";
import { Alert, type AlertTone } from "@/components/ui/Alert";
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
  panelFailure,
  type PanelFailure,
} from "@/components/ui/AdminPanel";

/**
 * Task 4.8 — stamped documents (DIAN) whose history row was never written
 * (`docs/AUDIT_REPORT.md` §6.2-C). ON DEMAND only: nothing loads until the admin
 * presses the button. Each repair is one Siigo read + one row, idempotent
 * server-side (task 4.7), so no confirmation step. Decisions live in
 * `@/mappers/historyRepairAdmin`; access is enforced by `requireAdmin` and
 * `ADMIN_ONLY_RULES`, not by hiding this component.
 * T14 14.18b (AD-07): solo presentación; los textos de los mappers no cambian (14.20d).
 */

const RESULT_TONE: Record<RepairResult["tone"], AlertTone> = { ok: "ok", warn: "warn", bad: "err" };
const alertIcon = "mt-0.5 h-4 w-4 shrink-0";

const KIND_LABEL: Record<HistoryOrphanWire["kind"], string> = {
  invoice: "Factura",
  annulment: "Nota crédito total",
  partial_credit_note: "Nota crédito parcial",
};

function orphanDetail(o: HistoryOrphanWire): string {
  const credit = o.kind === "partial_credit_note" && o.provetCreditNoteId ? `devolución #${o.provetCreditNoteId} · ` : "";
  return `· ${credit}consulta #${o.consultationId}`;
}

export function HistoryRepairPanel() {
  const [orphans, setOrphans] = useState<HistoryOrphanWire[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [failure, setFailure] = useState<PanelFailure | null>(null);
  const [repairingId, setRepairingId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, RepairResult>>({});

  const load = useCallback(async () => {
    setIsLoading(true);
    setFailure(null);
    setResults({});
    try {
      const { ok, status, data } = await apiRequest("/api/invoice-history/repair", { cache: "no-store" });
      const parsed = ok ? parseHistoryOrphansResponse(data) : null;
      setOrphans(parsed);
      if (!ok) {
        setFailure(panelFailure(status, { title: "No se pudo buscar lo que falta en el historial", text: historyOrphansErrorMessage(status) }));
      } else if (parsed === null) {
        setFailure({
          kind: "error",
          title: "El servidor devolvió una respuesta inesperada",
          text: "No se muestra la lista para no dar una falsa tranquilidad. Pulse «Buscar» para intentar de nuevo.",
        });
      }
    } catch {
      setOrphans(null);
      setFailure({ kind: "error", title: "No se pudo buscar lo que falta en el historial", text: "Error de red al consultar los documentos sin historial. Revise la conexión y pulse «Buscar»." });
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
    <PanelCard
      title="Reparar historial"
      actions={
        <Button size="sm" onClick={() => void load()} disabled={isLoading || repairingId !== null}>
          {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Search className="h-3.5 w-3.5" aria-hidden="true" />} Buscar
        </Button>
      }
    >
      <PanelPurpose>
        encontrar facturas y notas crédito que sí se emitieron ante la DIAN pero no quedaron en el historial, y agregarlas. No emite ni anula nada.
      </PanelPurpose>

      {failure && (
        <PanelFailureAlert
          failure={failure}
          sessionText="Vuelva a entrar para buscar; no se agregó nada."
          forbiddenText="Si necesita agregar un documento al historial, pídaselo a administración."
        />
      )}

      {isLoading && orphans === null && !failure && (
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Buscando…
        </div>
      )}

      {!isLoading && orphans === null && !failure && (
        <div className="flex items-center gap-2 rounded-md border border-grid-line px-3 py-4 text-[13px] text-muted">
          <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Pulse <b className="font-semibold text-slate-text">Buscar</b> para revisar. Puede tardar unos segundos.
          </span>
        </div>
      )}

      {orphans && orphans.length === 0 && (
        <Alert tone="ok" icon={<CheckCircle2 className={alertIcon} aria-hidden="true" />} title="El historial está completo">
          Todos los documentos emitidos aparecen en el historial.
        </Alert>
      )}

      {orphans && orphans.length > 0 && (
        <>
          <PanelSub tone="warn" icon={<AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />}>
            Documentos emitidos que faltan en el historial ({orphans.length})
          </PanelSub>
          <PanelList label="Documentos emitidos que faltan en el historial">
            {orphans.map((o) => {
              const result = results[o.documentId];
              const done = result?.tone === "ok";
              return (
                <PanelItem key={o.documentId} tone="warn">
                  <PanelItemHead
                    who={KIND_LABEL[o.kind]}
                    detail={orphanDetail(o)}
                    end={
                      done ? (
                        <Badge tone="ok" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>Agregada</Badge>
                      ) : (
                        <Button variant="primary" size="sm" onClick={() => void repair(o.documentId)} disabled={repairingId !== null || isLoading}>
                          {repairingId === o.documentId && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                          Agregar al historial
                        </Button>
                      )
                    }
                  />
                  <PanelMeta>{o.resolvedAt === null ? "fecha de emisión desconocida" : `emitida ${formatClaimAge(o.resolvedAt)}`}</PanelMeta>
                  {result && (
                    <Alert
                      tone={RESULT_TONE[result.tone]}
                      icon={result.tone === "ok" ? <CheckCircle2 className={alertIcon} aria-hidden="true" /> : result.tone === "warn" ? <AlertTriangle className={alertIcon} aria-hidden="true" /> : <OctagonX className={alertIcon} aria-hidden="true" />}
                      title={result.message}
                    />
                  )}
                </PanelItem>
              );
            })}
          </PanelList>
        </>
      )}
    </PanelCard>
  );
}
