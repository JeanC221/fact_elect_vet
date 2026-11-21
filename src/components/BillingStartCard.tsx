"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronRight, Info, Lock, OctagonX, RefreshCw } from "lucide-react";
import { credentialsConfigSchema } from "@/mappers/credentials";
import {
  billingStartSaveFailure,
  billingStartSituation,
  formatBillingStart,
  inputToIso,
  nowInputValue,
  parseBillingStartResponse,
  toInputValue,
  type BillingStartView,
  type SaveFailure,
} from "@/mappers/billingStartView";
import { apiRequest } from "@/services/apiClient";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { AyudaBoton } from "@/components/AyudaBoton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field, fieldAria, inputClasses } from "@/components/ui/Field";
import { PanelCard, SessionExpiredAlert } from "@/components/ui/AdminPanel";

/**
 * F.4 (§19.2-A) — «Inicio de la app»: from which Provet finalization the app bills. Everyone sees it; only an
 * administrator edits it (the server answers 403 to the rest, `PUT /api/settings/billing-start`). Presentation
 * only: what is billable is decided by the server (F.1–F.3). Wording and states: `docs/ui/mockups/12-corte-y-siigo.html` F-01…F-05.
 */

const ALERT_ICON = "mt-0.5 h-4 w-4 shrink-0";
const WHAT_IT_DOES = "Lo que Provet finalizó antes de esa fecha y hora se sigue facturando en Siigo Nube. Desde esa hora, se factura aquí.";

type Mode = "production" | "sandbox" | null;
type Load = { status: "loading" } | { status: "ready"; data: BillingStartView } | { status: "failed"; failure: SaveFailure | { kind: "error"; message: string } };

export function BillingStartCard({ isAdmin }: { isAdmin: boolean }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [mode, setMode] = useState<Mode>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [notice, setNotice] = useState<SaveFailure | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null); // ISO about to be saved
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  const reload = useCallback(async (): Promise<BillingStartView | null> => {
    try {
      const { ok, status, data } = await apiRequest("/api/settings/billing-start", { cache: "no-store" });
      const parsed = ok ? parseBillingStartResponse(data) : null;
      if (!alive.current) return null;
      if (parsed) {
        setLoad({ status: "ready", data: parsed });
        return parsed;
      }
      if (status === 401) setLoad({ status: "failed", failure: { kind: "session" } });
      else setLoad({ status: "failed", failure: { kind: "error", message: (data as { error?: { message?: string } } | null)?.error?.message ?? "No se pudo leer la fecha de inicio." } });
    } catch {
      if (alive.current) setLoad({ status: "failed", failure: { kind: "error", message: "No se pudo leer la fecha de inicio." } });
    }
    return null;
  }, []);

  useEffect(() => {
    alive.current = true;
    void reload();
    // The mode only decides how loud the «sin fecha» alert is; unreadable → the loud one (safe side).
    apiRequest("/api/emission-mode", { cache: "no-store" })
      .then(({ ok, data }) => {
        const parsed = ok ? credentialsConfigSchema.safeParse(data) : null;
        if (alive.current) setMode(parsed?.success ? parsed.data.mode : null);
      })
      .catch(() => undefined);
    return () => { alive.current = false; };
  }, [reload]);

  const startEditing = (data: BillingStartView) => {
    setValue(toInputValue(data.billingStartAt));
    setFieldError(undefined);
    setNotice(null);
    setEditing(true);
  };

  const askConfirmation = () => {
    const iso = inputToIso(value);
    if (!iso) {
      setFieldError("Escriba una fecha y hora válidas.");
      return;
    }
    setFieldError(undefined);
    setNotice(null);
    setConfirming(iso);
  };

  const save = async (data: BillingStartView, iso: string) => {
    setBusy(true);
    let failure: SaveFailure | null = null;
    try {
      const { ok, status, data: body } = await apiRequest("/api/settings/billing-start", {
        method: "PUT",
        body: { billingStartAt: iso, expectedBillingStartAt: data.billingStartAt },
      });
      const saved = ok ? parseBillingStartResponse(body) : null;
      if (saved) {
        if (alive.current) { setLoad({ status: "ready", data: saved }); setEditing(false); }
      } else {
        failure = billingStartSaveFailure(ok ? 200 : status, body); // a 2xx we cannot read is «uncertain», like a lost response
      }
    } catch {
      failure = billingStartSaveFailure(null, null);
    }
    if (!alive.current) return;
    setBusy(false);
    setConfirming(null);
    if (failure?.kind === "field") setFieldError(failure.message);
    else if (failure) setNotice(failure);
  };

  const refreshAfterDoubt = async () => {
    const fresh = await reload();
    if (fresh) { setNotice(null); setEditing(false); }
  };

  const body = (() => {
    if (load.status === "loading") return <p className="text-muted">Leyendo la fecha de inicio…</p>;
    if (load.status === "failed") {
      const f = load.failure;
      if (f.kind === "session") return <SessionExpiredAlert />;
      return (
        <Alert tone="err" icon={<OctagonX className={ALERT_ICON} aria-hidden="true" />} title="No se pudo leer la fecha de inicio" actions={<Button size="sm" onClick={() => { setLoad({ status: "loading" }); void reload(); }}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Reintentar</Button>}>
          {"message" in f ? f.message : null} Sin ella no se puede saber qué se factura aquí; avise al área que corresponde si sigue.
        </Alert>
      );
    }
    const { data } = load;
    const situation = billingStartSituation(mode, data.billingStartAt);
    const when = formatBillingStart(data.billingStartAt);

    if (!isAdmin) {
      return (
        <>
          {situation === "set" ? (
            <div className="flex flex-wrap items-center gap-2"><span className="text-muted">Desde</span><b className="text-slate-text">{when}</b></div>
          ) : situation === "missing_test" ? (
            <Alert tone="info" icon={<Info className={ALERT_ICON} aria-hidden="true" />} title="Todavía no hay fecha de inicio">En Pruebas todo se factura como hasta ahora. Antes de pasar a Producción, administración debe fijarla.</Alert>
          ) : (
            <Alert tone="err" icon={<OctagonX className={ALERT_ICON} aria-hidden="true" />} title="Sin fecha de inicio: en Producción nadie puede facturar">Avise al área que corresponde: debe fijarla en Ajustes.</Alert>
          )}
          <p className="flex flex-wrap items-center gap-1 text-muted">{WHAT_IT_DOES} <Lock className="h-3.5 w-3.5" aria-hidden="true" />Solo administración la cambia.</p>
        </>
      );
    }

    const savedBy = data.billingStartAt && data.updatedByName ? `Fijada por ${data.updatedByName} · ${formatBillingStart(data.updatedAt)}` : null;
    return (
      <>
        {!editing && situation === "missing_production" && (
          <Alert tone="err" icon={<OctagonX className={ALERT_ICON} aria-hidden="true" />} title="Sin fecha de inicio: en Producción nadie puede facturar" actions={<Button variant="primary" size="sm" onClick={() => startEditing(data)}>Fijar fecha de inicio</Button>}>
            Sin ella, la app podría emitir ante la DIAN ventas que la clínica ya facturó a mano en Siigo Nube. Fíjela antes de la primera factura real.
          </Alert>
        )}
        {!editing && situation === "missing_test" && (
          <Alert tone="info" icon={<Info className={ALERT_ICON} aria-hidden="true" />} title="Todavía no hay fecha de inicio" actions={<Button size="sm" onClick={() => startEditing(data)}>Fijar fecha de inicio</Button>}>
            En Pruebas todo se factura como hasta ahora. Antes de pasar a Producción, fíjela.
          </Alert>
        )}
        {!editing && situation === "set" && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted">Desde</span><b className="text-slate-text">{when}</b>
            {savedBy && <span className="text-xs text-muted">{savedBy}</span>}
            <span className="flex-1" />
            <Button size="sm" onClick={() => startEditing(data)}>Cambiar fecha</Button>
          </div>
        )}
        {editing && (
          <>
            <Field id="billing-start-input" label="Fecha y hora de inicio (hora de Colombia)" error={fieldError} help="Entre hace 1 día y 7 días adelante. Para atrasarla más, se corrige en la base de datos tras revisar Siigo Nube.">
              <div className="flex flex-wrap gap-2">
                <input
                  id="billing-start-input"
                  type="datetime-local"
                  value={value}
                  onChange={(e) => { setValue(e.target.value); setFieldError(undefined); }}
                  className={`${inputClasses(Boolean(fieldError))} max-w-[240px]`}
                  {...fieldAria("billing-start-input", fieldError, true)}
                />
                <Button onClick={() => { setValue(nowInputValue(new Date())); setFieldError(undefined); }}>Usar la hora actual</Button>
              </div>
            </Field>
            {inputToIso(value) && (
              <Alert tone="warn" icon={<AlertTriangle className={ALERT_ICON} aria-hidden="true" />} title="Qué pasa con esta fecha">
                Toda consulta que Provet finalizó <b>antes</b> de {formatBillingStart(inputToIso(value))} sale de «Por facturar» y no se puede emitir aquí. Las finalizadas desde esa hora, sí.
              </Alert>
            )}
          </>
        )}
        {notice?.kind === "conflict" && (
          <Alert tone="warn" icon={<AlertTriangle className={ALERT_ICON} aria-hidden="true" />} title="Otro administrador cambió la fecha mientras usted la editaba" actions={<Button size="sm" onClick={() => void refreshAfterDoubt()}>Usar el valor actual</Button>}>
            {notice.current ? <>Valor actual: <b>{formatBillingStart(notice.current)}</b>. </> : null}No se guardó nada.
          </Alert>
        )}
        {notice?.kind === "not_saved" && (
          <Alert tone="warn" icon={<AlertTriangle className={ALERT_ICON} aria-hidden="true" />} title="No se guardó nada">{notice.message}</Alert>
        )}
        {notice?.kind === "uncertain" && (
          <Alert tone="err" icon={<OctagonX className={ALERT_ICON} aria-hidden="true" />} title="No se pudo confirmar el guardado" actions={<Button size="sm" onClick={() => void refreshAfterDoubt()}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Actualizar</Button>}>
            {notice.message}
          </Alert>
        )}
        {notice?.kind === "session" && <SessionExpiredAlert>Por seguridad, la sesión dura 8 horas. Vuelva a entrar para fijar la fecha.</SessionExpiredAlert>}
        {notice?.kind === "forbidden" && <Alert tone="info" icon={<Lock className={ALERT_ICON} aria-hidden="true" />} title="Solo administración puede cambiar la fecha" />}
        {editing && (
          <div className="flex gap-2">
            <Button variant="primary" onClick={askConfirmation} disabled={busy}>Guardar</Button>
            <Button onClick={() => { setEditing(false); setNotice(null); setFieldError(undefined); }} disabled={busy}>Cancelar</Button>
          </div>
        )}
        {!editing && <p className="text-muted">{WHAT_IT_DOES}</p>}
        <ConfirmDialog
          open={confirming !== null}
          tone="primary"
          title="¿Fijar el inicio de la app?"
          summary={
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">Inicio de la app</span>
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone="neutral">{when ?? "Sin fecha"}</Badge>
                <ChevronRight className="h-4 w-4 text-muted" aria-hidden="true" />
                <Badge tone="ok">{formatBillingStart(confirming)}</Badge>
              </span>
            </div>
          }
          consequence={
            <ul className="list-disc space-y-1 pl-4">
              <li>Lo que Provet finalizó antes de esa hora se factura en Siigo Nube, no aquí.</li>
              <li>Aplica a todos los puestos en el siguiente refresco de la cola.</li>
              <li>Después solo se puede mover hacia adelante, o 1 día hacia atrás.</li>
            </ul>
          }
          confirmLabel="Fijar fecha de inicio"
          busyLabel="Guardando…"
          busy={busy}
          onConfirm={() => { if (confirming) void save(data, confirming); }}
          onCancel={() => setConfirming(null)}
        />
      </>
    );
  })();

  return <PanelCard title="Inicio de la app" actions={<AyudaBoton pantalla="inicio" />}>{body}</PanelCard>;
}
