"use client";

import { useCallback, useState } from "react";
import { CheckCircle2, HelpCircle, List, Loader2, OctagonX, Search } from "lucide-react";
import {
  AUDIT_EVENT_FILTERS,
  auditActorLabel,
  auditErrorMessage,
  auditOutcomeLabel,
  auditOutcomeTone,
  buildAuditQuery,
  describeAuditEvent,
  describeAuditSubject,
  describeAuditTechnical,
  formatAuditTime,
  mergeAuditPages,
  parseAuditResponse,
  type AuditEventWire,
} from "@/mappers/auditAdmin";
import { apiRequest } from "@/services/apiClient";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { inputClasses, selectClasses } from "@/components/ui/Field";
import { PanelCard, PanelFailureAlert, PanelPurpose, panelFailure, type PanelFailure } from "@/components/ui/AdminPanel";

/**
 * Task 3.11 — admin «Auditoría» panel. ON DEMAND only (button «Buscar», no mount
 * fetch). Read-only; «Cargar más» follows the route's cursor. An unreadable body
 * is an error, never «Sin eventos». Decisions live in `@/mappers/auditAdmin`.
 * T14 14.18b (AD-10/AD-11): tabla de 1040 px con el evento en español (el id interno queda pequeño, para soporte).
 */

const OUTCOME_BADGE: Record<ReturnType<typeof auditOutcomeTone>, { tone: BadgeTone; Icon: typeof CheckCircle2 }> = {
  accepted: { tone: "ok", Icon: CheckCircle2 },
  rejected: { tone: "err", Icon: OctagonX },
  draft: { tone: "warn", Icon: HelpCircle },
};

const th = "px-3 py-2 text-left text-xs font-semibold text-muted";
const td = "px-3 py-2 align-top";

export function AuditPanel() {
  const [event, setEvent] = useState("");
  const [consultationId, setConsultationId] = useState("");
  const [events, setEvents] = useState<AuditEventWire[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [failure, setFailure] = useState<PanelFailure | null>(null);

  const load = useCallback(
    async (more: boolean) => {
      setIsLoading(true);
      setFailure(null);
      try {
        const qs = buildAuditQuery({ event, consultationId }, more ? cursor : null);
        const { ok, status, data } = await apiRequest(`/api/audit-events${qs}`, { cache: "no-store" });
        if (!ok) {
          if (!more) setEvents(null);
          setFailure(
            panelFailure(status, {
              title: status === 400 ? "Los filtros no son válidos" : "No se pudo leer el registro de auditoría",
              text: status === 503 ? "No se muestra una lista a medias. Intente de nuevo en un minuto." : auditErrorMessage(status),
            }),
          );
          return;
        }
        const parsed = parseAuditResponse(data);
        if (parsed === null) {
          if (!more) setEvents(null);
          setFailure({
            kind: "error",
            title: "El servidor devolvió una respuesta inesperada",
            text: "No se muestra la lista para no dar una falsa tranquilidad. Pulse «Buscar» para intentar de nuevo.",
          });
          return;
        }
        setEvents((prev) => (more && prev ? mergeAuditPages(prev, parsed.events) : parsed.events));
        setCursor(parsed.nextCursor);
      } catch {
        if (!more) setEvents(null);
        setFailure({ kind: "error", title: "No se pudo leer el registro de auditoría", text: "Error de red al consultar la auditoría. Revise la conexión y pulse «Buscar»." });
      } finally {
        setIsLoading(false);
      }
    },
    [event, consultationId, cursor],
  );

  const hasFilters = event !== "" || consultationId.trim() !== "";
  const clearFilters = () => {
    setEvent("");
    setConsultationId("");
    setEvents(null);
    setCursor(null);
    setFailure(null);
  };

  return (
    <PanelCard title="Auditoría" wide meta="Hora de Colombia · más recientes primero">
      <PanelPurpose>ver quién emitió, anuló, desbloqueó o cambió la configuración, y cuándo.</PanelPurpose>

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="audit-event" className="text-xs font-semibold text-muted">Tipo</label>
        <select id="audit-event" value={event} onChange={(e) => setEvent(e.target.value)} className={`${selectClasses()} !w-56`}>
          {AUDIT_EVENT_FILTERS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <label htmlFor="audit-consultation" className="text-xs font-semibold text-muted">Consulta</label>
        <input
          id="audit-consultation"
          placeholder="N.º de consulta"
          value={consultationId}
          onChange={(e) => setConsultationId(e.target.value)}
          className={`${inputClasses()} !w-36`}
        />
        <Button size="sm" onClick={() => void load(false)} disabled={isLoading}>
          {isLoading && !events ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Search className="h-3.5 w-3.5" aria-hidden="true" />} Buscar
        </Button>
      </div>

      {failure && (
        <PanelFailureAlert
          failure={failure}
          sessionText="Vuelva a entrar para ver la auditoría."
          forbiddenText="Si necesita ver la auditoría, pídaselo a administración."
        />
      )}

      {events === null && !failure && !isLoading && (
        <div className="flex items-center gap-2 rounded-md border border-grid-line px-3 py-4 text-[13px] text-muted">
          <List className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Elija los filtros y pulse <b className="font-semibold text-slate-text">Buscar</b>.
          </span>
        </div>
      )}

      {events === null && !failure && isLoading && (
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Buscando…
        </div>
      )}

      {events && events.length === 0 && (
        <div className="flex flex-col items-start gap-2 rounded-md border border-grid-line px-3 py-4 text-[13px] text-muted">
          <p className="flex items-center gap-2 font-semibold text-slate-text">
            <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            {hasFilters ? "Ningún evento coincide con estos filtros" : "Todavía no hay eventos registrados"}
          </p>
          {hasFilters && <p>Pruebe con otro tipo o quite el filtro de consulta.</p>}
          {hasFilters && (
            <Button size="sm" onClick={clearFilters}>
              Quitar filtros
            </Button>
          )}
        </div>
      )}

      {events && events.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-md border border-grid-line">
            <table className="w-full border-collapse text-[13px] text-slate-text">
              <thead className="bg-cool-grey">
                <tr>
                  <th scope="col" className={th}>Cuándo</th>
                  <th scope="col" className={th}>Qué pasó</th>
                  <th scope="col" className={th}>Quién</th>
                  <th scope="col" className={th}>Consulta / documento</th>
                  <th scope="col" className={th}>Resultado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-grid-line">
                {events.map((e) => {
                  const { tone, Icon } = OUTCOME_BADGE[auditOutcomeTone(e.outcome)];
                  const technical = describeAuditTechnical(e);
                  return (
                    <tr key={e.id}>
                      <td className={`${td} whitespace-nowrap`}>{formatAuditTime(e.occurredAt)}</td>
                      <td className={td}>
                        <span className="font-semibold">{describeAuditEvent(e.event)}</span>
                        <span className="block break-all font-mono text-xs text-muted">{e.event}</span>
                      </td>
                      <td className={td}>{auditActorLabel(e.actorRole)}</td>
                      <td className={td}>{describeAuditSubject(e) || "—"}</td>
                      <td className={td}>
                        <Badge tone={tone} icon={<Icon className="h-3.5 w-3.5" aria-hidden="true" />}>
                          {auditOutcomeLabel(e.outcome)}
                        </Badge>
                        {technical && (
                          <details className="mt-1 text-xs text-muted">
                            <summary className="cursor-pointer">Detalle técnico</summary>
                            <span className="font-mono">{technical}</span>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {cursor && (
            <div>
              <Button size="sm" onClick={() => void load(true)} disabled={isLoading}>
                {isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />} Cargar más
              </Button>
            </div>
          )}
        </>
      )}
    </PanelCard>
  );
}
