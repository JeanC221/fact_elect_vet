"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Clock, HelpCircle, OctagonAlert, RefreshCw } from "lucide-react";
import { healthReportSchema, type HealthReport, type ServiceHealth, type ServiceName, type ServiceState } from "@/schemas/health";
import { apiRequest } from "@/services/apiClient";
import { Alert, type AlertTone } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

const REFRESH_MS = 60_000;

// Estado → palabras de recepción, tono y color del punto (el estado va también en texto e ícono; el punto es de apoyo).
const STATE_VIEW: Record<ServiceState, { word: string; tone: BadgeTone; dot: string; Icon: typeof CheckCircle2 }> = {
  online: { word: "Funciona", tone: "ok", dot: "bg-status-accepted-text", Icon: CheckCircle2 },
  degraded: { word: "Responde lento", tone: "warn", dot: "bg-status-draft-text", Icon: Clock },
  offline: { word: "No responde", tone: "err", dot: "bg-danger", Icon: OctagonAlert },
  unknown: { word: "Sin datos", tone: "neutral", dot: "bg-muted", Icon: HelpCircle },
};

const SERVICE_NAME: Record<ServiceName, string> = { provet: "Provet Cloud", siigo: "Siigo Nube", dian: "DIAN" };

export interface HealthSummary {
  tone: AlertTone;
  title: string;
  hint?: string;
}

/** Resumen según el peor estado y el servicio afectado (M-09): nunca verde si algún servicio falla. */
export function summarizeHealth(services: ServiceHealth[]): HealthSummary {
  const bad = (name: ServiceName, state: ServiceState) => services.some((s) => s.name === name && s.state === state);
  if (bad("siigo", "offline")) {
    return {
      tone: "err",
      title: "Siigo no responde: por ahora no se pueden emitir facturas ni notas crédito",
      hint: "La cola de Provet sigue funcionando. Espere unos minutos y pulse «Actualizar». Si pasa de 30 minutos, avise al área que corresponde.",
    };
  }
  if (bad("provet", "offline")) {
    return {
      tone: "warn",
      title: "Provet no responde: la cola puede estar desactualizada",
      hint: "Espere unos minutos y pulse «Actualizar». Si pasa de 30 minutos, avise al área que corresponde.",
    };
  }
  if (services.some((s) => s.state === "degraded")) {
    return { tone: "warn", title: "Un servicio responde lento: puede facturar, pero algunas acciones pueden tardar" };
  }
  if (services.some((s) => s.state === "unknown")) {
    return { tone: "warn", title: "No se pudo confirmar el estado de algún servicio" };
  }
  return { tone: "ok", title: "Todo funciona: puede facturar" };
}

const SUMMARY_ICON: Record<AlertTone, ReactNode> = {
  err: <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />,
  warn: <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />,
  info: <HelpCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />,
  ok: <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />,
};

const clock = new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false });

function formatClock(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : clock.format(d);
}

/** Latencia en segundos con coma, solo para el `title` (el administrador la ve al pasar el cursor). */
function formatLatency(ms: number | null): string | undefined {
  return ms == null ? undefined : `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}

/** Fetch the same-origin health endpoint and validate with Zod. */
async function fetchHealth(): Promise<HealthReport> {
  const { ok, data } = await apiRequest("/api/health", { cache: "no-store" });
  if (!ok) throw new Error("health");
  return healthReportSchema.parse(data);
}

/**
 * Estado de las conexiones con Provet Cloud, Siigo Nube y la DIAN (A-01…A-03).
 * Consulta /api/health (nunca las APIs externas) cada 60 s y a mano. El resumen sale del peor estado; al
 * refrescar no desaparece (solo gira el ícono); si la revisión misma falla, se avisa aparte y se conserva la última.
 */
export function HealthCheckStatus({ wide = false }: { wide?: boolean } = {}) {
  const [report, setReport] = useState<HealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await fetchHealth());
      setError(false);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    run();
    timer.current = setInterval(run, REFRESH_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [run]);

  const summary = report && !error ? summarizeHealth(report.services) : null;
  const lastCheck = report ? formatClock(report.checkedAt) : null;

  return (
    <section className={`w-full ${wide ? "max-w-[760px]" : "max-w-md"} rounded-md border border-grid-line bg-pure-white`}>
      <header className="flex items-center gap-2.5 border-b border-grid-line px-3.5 py-2.5">
        <h2 className="text-[15px] font-semibold text-slate-text">Conexiones</h2>
        <span className="flex-1" />
        {lastCheck && (
          <span className="text-xs text-muted">{error ? `Última revisión: ${lastCheck}` : `Revisado a las ${lastCheck}`}</span>
        )}
        <Button size="sm" onClick={run} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          {loading ? "Revisando…" : "Actualizar"}
        </Button>
      </header>

      <div className="flex flex-col gap-2.5 px-3.5 py-3">
        {summary ? (
          <Alert tone={summary.tone} icon={SUMMARY_ICON[summary.tone]} title={summary.title}>
            {summary.hint}
          </Alert>
        ) : (
          error && (
            <Alert
              tone="warn"
              icon={SUMMARY_ICON.warn}
              title="No se pudieron revisar las conexiones"
              actions={
                <Button size="sm" onClick={run} disabled={loading}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reintentar
                </Button>
              }
            >
              {lastCheck
                ? `Puede ser el internet de este equipo. Lo de abajo es la última revisión (${lastCheck}).`
                : "Puede ser el internet de este equipo. Revise la conexión y vuelva a intentar."}
            </Alert>
          )
        )}

        <ul className={error ? "opacity-60" : undefined}>
          {!report && loading
            ? Array.from({ length: 3 }).map((_, i) => (
                <li key={i} className="flex items-center gap-2.5 border-b border-grid-line py-2 last:border-b-0">
                  <span className="h-2 w-2 rounded-full bg-grid-line" />
                  <span className="h-3 w-24 rounded-sm bg-cool-grey" />
                  <span className="ml-auto h-5 w-20 rounded-md bg-cool-grey" />
                </li>
              ))
            : report?.services.map((s) => {
                const view = STATE_VIEW[s.state] ?? STATE_VIEW.unknown;
                const technical = s.state !== "online" ? s.detail : null;
                return (
                  <li key={s.name} className="flex flex-wrap items-center gap-2.5 border-b border-grid-line py-2 last:border-b-0">
                    <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${view.dot}`} aria-hidden="true" />
                    <span className="flex-1 text-sm font-semibold text-slate-text">
                      {SERVICE_NAME[s.name] ?? s.label}
                      {s.name === "dian" && <span className="text-xs font-normal text-muted"> · se revisa a través de Siigo</span>}
                    </span>
                    <Badge tone={view.tone} title={formatLatency(s.latencyMs)} icon={<view.Icon className="h-3.5 w-3.5" aria-hidden="true" />}>
                      {view.word}
                    </Badge>
                    {technical && s.name !== "dian" && (
                      <details className="basis-full pl-[18px] text-xs text-muted">
                        <summary className="cursor-pointer">Detalle técnico</summary>
                        {technical}
                      </details>
                    )}
                  </li>
                );
              })}
        </ul>
      </div>
    </section>
  );
}
