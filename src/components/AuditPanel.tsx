"use client";

import { useCallback, useState } from "react";
import { AlertTriangle, Loader2, Search } from "lucide-react";
import {
  AUDIT_EVENT_FILTERS,
  auditErrorMessage,
  auditOutcomeTone,
  buildAuditQuery,
  describeAuditContext,
  describeAuditOutcome,
  describeAuditRole,
  formatAuditTime,
  mergeAuditPages,
  parseAuditResponse,
  type AuditEventWire,
} from "@/mappers/auditAdmin";
import { apiRequest } from "@/services/apiClient";

/**
 * Task 3.11 — admin «Auditoría» panel. ON DEMAND only (button «Buscar», no mount
 * fetch). Read-only; «Cargar más» follows the route's cursor. An unreadable body
 * is an error, never «Sin eventos». Decisions live in `@/mappers/auditAdmin`.
 */

// Full literal class names: Tailwind cannot see a template-built `status-${tone}-…`.
const TONE_CLASS = {
  accepted: "border-status-accepted-border bg-status-accepted-bg",
  rejected: "border-status-rejected-border bg-status-rejected-bg",
  draft: "border-status-draft-border bg-status-draft-bg",
} as const;

const inputClass = "rounded-md border border-grid-line bg-pure-white px-2 py-1 text-xs text-slate-text";

export function AuditPanel() {
  const [event, setEvent] = useState("");
  const [consultationId, setConsultationId] = useState("");
  const [events, setEvents] = useState<AuditEventWire[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(
    async (more: boolean) => {
      setIsLoading(true);
      setLoadError(null);
      try {
        const qs = buildAuditQuery({ event, consultationId }, more ? cursor : null);
        const { ok, status, data } = await apiRequest(`/api/audit-events${qs}`, { cache: "no-store" });
        if (!ok) {
          if (!more) setEvents(null);
          setLoadError(auditErrorMessage(status));
          return;
        }
        const parsed = parseAuditResponse(data);
        if (parsed === null) {
          if (!more) setEvents(null);
          setLoadError("El servidor devolvió una respuesta inesperada. No se muestra la lista para no dar una falsa tranquilidad.");
          return;
        }
        setEvents((prev) => (more && prev ? mergeAuditPages(prev, parsed.events) : parsed.events));
        setCursor(parsed.nextCursor);
      } catch {
        if (!more) setEvents(null);
        setLoadError("Error de red al consultar la auditoría.");
      } finally {
        setIsLoading(false);
      }
    },
    [event, consultationId, cursor],
  );

  return (
    <section className="flex w-full max-w-md flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-3">
      <div className="flex items-center justify-between border-b border-grid-line pb-2">
        <h2 className="text-base font-semibold text-slate-text">Auditoría</h2>
        <button
          type="button"
          onClick={() => void load(false)}
          disabled={isLoading}
          className="inline-flex items-center gap-1 rounded-md border border-grid-line px-2 py-1 text-[11px] font-semibold text-slate-text hover:bg-cool-grey disabled:opacity-50"
        >
          {isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />} Buscar
        </button>
      </div>

      <div className="flex gap-2">
        <select aria-label="Tipo de evento" value={event} onChange={(e) => setEvent(e.target.value)} className={`${inputClass} flex-1`}>
          {AUDIT_EVENT_FILTERS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <input
          aria-label="Consulta"
          placeholder="N.º de consulta"
          value={consultationId}
          onChange={(e) => setConsultationId(e.target.value)}
          className={`${inputClass} w-32`}
        />
      </div>

      <p className="text-[11px] text-muted">
        Rastro de emisiones, liberaciones, cambios de configuración e inicios de sesión. Más recientes primero; hora de Bogotá.
      </p>

      {loadError && (
        <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg p-2 text-xs text-status-rejected-text" role="alert">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {events && events.length === 0 && (
        <p className="rounded-md border border-grid-line bg-cool-grey px-2 py-1.5 text-xs text-muted">Sin eventos.</p>
      )}

      {events && events.length > 0 && (
        <div className="flex flex-col gap-2">
          {events.map((e) => {
            return (
              <div key={e.id} className={`flex flex-col gap-0.5 rounded-md border p-2 ${TONE_CLASS[auditOutcomeTone(e.outcome)]}`}>
                <span className="text-xs font-semibold text-slate-text">
                  {e.event} · {describeAuditOutcome(e.outcome)}
                </span>
                <span className="text-2xs text-muted">
                  {formatAuditTime(e.occurredAt)} · {describeAuditRole(e.actorRole)}
                </span>
                {describeAuditContext(e) && <span className="text-2xs text-muted">{describeAuditContext(e)}</span>}
              </div>
            );
          })}
          {cursor && (
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={isLoading}
              className="rounded-md border border-grid-line px-2 py-1 text-[11px] font-semibold text-slate-text hover:bg-cool-grey disabled:opacity-50"
            >
              Cargar más
            </button>
          )}
        </div>
      )}
    </section>
  );
}
