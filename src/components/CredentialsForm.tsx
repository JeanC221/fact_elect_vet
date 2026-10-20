"use client";

import { useState, type KeyboardEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, Eye, EyeOff, Info, Loader2, OctagonAlert, RefreshCw, Save } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field, fieldAria, inputClasses } from "@/components/ui/Field";
import {
  credentialsSchema, CREDENTIAL_LABELS, SECRET_FIELDS, type ConnectionTestOutcome, type Credentials, type EnvironmentMode,
} from "@/mappers/credentials";

interface CredentialsFormProps {
  initialMode: EnvironmentMode;
  configuredMap: Record<string, boolean>;
  onSave: (values: Credentials, mode: EnvironmentMode) => void | Promise<void>;
  onTestConnection: (values: Credentials) => Promise<ConnectionTestOutcome>;
}

const FIELD_ORDER: (keyof Credentials)[] = ["partnerId", "username", "accessKey", "clientId", "clientSecret"];
const MODE_ORDER: EnvironmentMode[] = ["sandbox", "production"];

/** Mismo modo, mismos colores que la barra de la app (A-05): Producción verde, Pruebas ámbar. */
const MODE_INFO: Record<EnvironmentMode, { name: string; badge: string; tone: "ok" | "warn"; text: string }> = {
  sandbox: {
    name: "Pruebas",
    badge: "no van a la DIAN",
    tone: "warn",
    text: "Las facturas se crean en Siigo pero no llegan a la DIAN y no tienen validez legal. Solo para practicar.",
  },
  production: {
    name: "Producción",
    badge: "facturas reales",
    tone: "ok",
    text: "Cada factura va a la DIAN y tiene validez legal. Es el modo de trabajo normal.",
  },
};

const ICON = "h-4 w-4 shrink-0";

function ModeBadge({ mode }: { mode: EnvironmentMode }) {
  const info = MODE_INFO[mode];
  const Icon = info.tone === "ok" ? CheckCircle2 : AlertTriangle;
  return <Badge tone={info.tone} icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}>{info.badge}</Badge>;
}

function choiceClasses(selected: boolean, disabled: boolean): string {
  const tone = selected ? "border-clinical-blue bg-info-bg ring-1 ring-inset ring-clinical-blue" : "border-input-border bg-pure-white hover:bg-cool-grey";
  return `flex cursor-pointer items-start gap-2.5 rounded-md border p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-clinical-blue ${tone}${disabled ? " cursor-not-allowed opacity-50" : ""}`;
}

/** Resultado de «Probar conexión» (A-08): aceptó, rechazó las llaves o no respondió. */
function TestResult({ outcome }: { outcome: ConnectionTestOutcome }) {
  if (outcome === "ok") {
    return <Alert tone="ok" icon={<CheckCircle2 className={`mt-0.5 ${ICON}`} aria-hidden="true" />} title="Conexión correcta: Siigo aceptó las llaves" />;
  }
  if (outcome === "rejected") {
    return (
      <Alert tone="err" icon={<OctagonAlert className={`mt-0.5 ${ICON}`} aria-hidden="true" />} title="Siigo rechazó las llaves">
        Revise que estén bien copiadas del portal de Siigo. No se guardó nada.
      </Alert>
    );
  }
  return (
    <Alert tone="warn" icon={<Clock className={`mt-0.5 ${ICON}`} aria-hidden="true" />} title="Siigo no responde">
      Las llaves no se pudieron probar. Intente de nuevo en unos minutos.
    </Alert>
  );
}

/** Presentational credentials form (client): Zod validation, secret masking, Pruebas/Producción choice cards and a confirmation
 * before the mode changes (A-06/A-07). Delegates persistence to onSave. Ctrl/Cmd+Enter submits (never confirms the dialog). */
export function CredentialsForm({ initialMode, configuredMap, onSave, onTestConnection }: CredentialsFormProps) {
  const [mode, setMode] = useState<EnvironmentMode>(initialMode);
  const [showSecret, setShowSecret] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestOutcome | null>(null);
  /** Valores ya validados que esperan la confirmación del cambio de modo. */
  const [pending, setPending] = useState<Credentials | null>(null);
  const { register, handleSubmit, formState: { errors }, getValues } = useForm<Credentials>({
    resolver: zodResolver(credentialsSchema),
    defaultValues: { partnerId: "", username: "", accessKey: "", clientId: "", clientSecret: "" },
  });
  const save = async (values: Credentials) => {
    setIsSubmitting(true);
    try { await onSave(values, mode); } finally { setIsSubmitting(false); setPending(null); }
  };
  // El modo vigente es `initialMode` (la página lo actualiza solo cuando el servidor confirma el guardado).
  const onSubmit = async (values: Credentials) => {
    if (mode !== initialMode) { setPending(values); return; }
    await save(values);
  };
  const handleTest = async () => {
    setIsTesting(true); setTestResult(null);
    try { setTestResult(await onTestConnection(getValues())); } catch { setTestResult("unavailable"); } finally { setIsTesting(false); }
  };
  const toggleSecret = (id: string) => setShowSecret((s) => ({ ...s, [id]: !s[id] }));
  const onKey = (e: KeyboardEvent) => { if (pending === null && (e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); handleSubmit(onSubmit)(); } };
  const toProduction = mode === "production";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" onKeyDown={onKey}>
      <Alert tone="info" icon={<Info className={`mt-0.5 ${ICON}`} aria-hidden="true" />} title="Las llaves de Siigo las configura el técnico en el servidor.">
        Este formulario no las guarda: las usa para probar la conexión y para validar el cambio de modo. Escriba las 5 llaves para guardar o probar.
      </Alert>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        {FIELD_ORDER.map((id) => {
          const isSecret = SECRET_FIELDS.has(id);
          const shown = showSecret[id];
          const error = errors[id]?.message;
          const label = CREDENTIAL_LABELS[id];
          return (
            <Field
              key={id}
              id={id}
              label={label}
              error={error}
              help={configuredMap[id] ? (
                <span className="inline-flex items-center gap-1 font-semibold text-status-accepted-text">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />Configurada en el servidor
                </span>
              ) : undefined}
            >
              <div className="relative">
                <input
                  id={id}
                  type={isSecret ? (shown ? "text" : "password") : "text"}
                  autoComplete="off"
                  className={`${inputClasses(Boolean(error))}${isSecret ? " pr-16" : ""}`}
                  disabled={isSubmitting}
                  {...fieldAria(id, error, Boolean(configuredMap[id]))}
                  {...register(id)}
                />
                {isSecret && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => toggleSecret(id)}
                    disabled={isSubmitting}
                    aria-pressed={Boolean(shown)}
                    aria-label={`${shown ? "Ocultar" : "Ver"} ${label}`}
                    className="absolute right-1 top-1/2 -translate-y-1/2"
                  >
                    {shown ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                    {shown ? "Ocultar" : "Ver"}
                  </Button>
                )}
              </div>
            </Field>
          );
        })}
      </div>

      <fieldset className="space-y-1.5">
        <legend className="mb-1.5 text-[13px] font-medium text-slate-text">Modo de emisión</legend>
        <div className="grid grid-cols-2 gap-3">
          {MODE_ORDER.map((m) => {
            const info = MODE_INFO[m];
            return (
              <label key={m} className={choiceClasses(mode === m, isSubmitting)}>
                <input
                  type="radio"
                  name="emission-mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => setMode(m)}
                  disabled={isSubmitting}
                  className="mt-1 h-4 w-4 shrink-0 accent-clinical-blue"
                />
                <span className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-text">
                    {info.name} <ModeBadge mode={m} />
                  </span>
                  <span className="text-[13px] text-muted">{info.text}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex gap-3">
        <Button type="submit" variant="primary" size="lg" disabled={isSubmitting} className="flex-1">
          {isSubmitting ? (
            <><Loader2 className={`${ICON} motion-safe:animate-spin`} aria-hidden="true" /> Guardando…</>
          ) : (
            <><Save className={ICON} aria-hidden="true" /> Guardar modo de emisión</>
          )}
        </Button>
        <Button variant="secondary" size="lg" onClick={handleTest} disabled={isTesting || isSubmitting} className="flex-1">
          {isTesting ? (
            <><Loader2 className={`${ICON} motion-safe:animate-spin`} aria-hidden="true" /> Probando…</>
          ) : (
            <><RefreshCw className={ICON} aria-hidden="true" /> Probar conexión con Siigo</>
          )}
        </Button>
      </div>
      {testResult !== null && <TestResult outcome={testResult} />}
      <p className="text-center text-xs text-muted">Atajo: Ctrl + Enter para guardar</p>

      <ConfirmDialog
        open={pending !== null}
        title={toProduction ? "¿Pasar a Producción?" : "¿Volver a Pruebas?"}
        tone={toProduction ? "primary" : "danger"}
        summary={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={toProduction ? "warn" : "ok"} icon={toProduction ? <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}>
              {toProduction ? "Pruebas" : "Producción"}
            </Badge>
            <ArrowRight className="h-4 w-4 text-muted" aria-hidden="true" />
            <Badge tone={toProduction ? "ok" : "warn"} icon={toProduction ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}>
              {toProduction ? "Producción · facturas reales" : "Pruebas · no van a la DIAN"}
            </Badge>
          </div>
        }
        consequence={toProduction ? undefined : (
          <><b>Las facturas que se emitan desde ahora no llegarán a la DIAN y no tendrán validez legal.</b> Aplica a todos los puestos. Úselo solo si un técnico se lo pidió.</>
        )}
        confirmLabel={toProduction ? "Pasar a Producción" : "Volver a Pruebas"}
        busyLabel="Guardando…"
        showClose
        busy={isSubmitting}
        onConfirm={() => { if (pending) void save(pending); }}
        onCancel={() => setPending(null)}
      >
        {toProduction && (
          <ul className="list-disc space-y-1 pl-[18px] text-sm">
            <li>Desde ahora, cada factura y nota crédito que se emita va a la DIAN y tiene validez legal.</li>
            <li>Aplica a todos los puestos en cuanto recarguen la página.</li>
            <li>Las facturas de prueba que ya existen no cambian.</li>
          </ul>
        )}
      </ConfirmDialog>
    </form>
  );
}
