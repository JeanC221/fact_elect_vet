"use client";

import { KEYS_WORK_TEXT } from "@/mappers/uxPulido";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Clock, Eye, EyeOff, Info, Loader2, OctagonAlert, RefreshCw, Save } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmissionModeCards } from "@/components/EmissionModeCards";
import { ModeChangeSummary } from "@/components/ModeChangeSummary";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Field, fieldAria, inputClasses } from "@/components/ui/Field";
import { credentialsOptionalSchema, strictCredentialErrors, CREDENTIAL_LABELS, SECRET_FIELDS, type ConnectionTestOutcome, type Credentials, type EnvironmentMode } from "@/mappers/credentials";

interface CredentialsFormProps {
  initialMode: EnvironmentMode;
  /** PC5: false hasta que la pantalla leyó el modo del servidor; sin esa lectura no hay `expectedMode` y no se guarda. */
  canSave?: boolean;
  configuredMap: Record<string, boolean>;
  onSave: (values: Credentials, mode: EnvironmentMode) => void | Promise<void>;
  onTestConnection: (values: Credentials) => Promise<ConnectionTestOutcome>;
}

const FIELD_ORDER: (keyof Credentials)[] = ["partnerId", "username", "accessKey"];
const ICON = "h-4 w-4 shrink-0";
/** Resultado de «Probar conexión» (A-08): aceptó, rechazó las llaves o no respondió. */
export function TestResult({ outcome }: { outcome: ConnectionTestOutcome }) {
  if (outcome === "ok") {
    return <Alert tone="ok" icon={<CheckCircle2 className={`mt-0.5 ${ICON}`} aria-hidden="true" />} title="Conexión correcta: Siigo aceptó las llaves">{KEYS_WORK_TEXT}</Alert>;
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
 * before the mode changes (A-06/A-07). Delegates persistence to onSave. */
export function CredentialsForm({ initialMode, canSave = true, configuredMap, onSave, onTestConnection }: CredentialsFormProps) {
  const [mode, setMode] = useState<EnvironmentMode>(initialMode);
  const [showSecret, setShowSecret] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestOutcome | null>(null);
  /** Valores ya validados que esperan la confirmación del cambio de modo. */
  const [pending, setPending] = useState<Credentials | null>(null);
  const { register, handleSubmit, formState: { errors }, getValues, setError } = useForm<Credentials>({
    resolver: zodResolver(credentialsOptionalSchema),
    defaultValues: { partnerId: "", username: "", accessKey: "" },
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
    const missing = strictCredentialErrors(getValues());
    if (missing) { for (const [k, m] of Object.entries(missing)) setError(k as keyof Credentials, { message: m }); return; }
    setIsTesting(true); setTestResult(null);
    try { setTestResult(await onTestConnection(getValues())); } catch { setTestResult("unavailable"); } finally { setIsTesting(false); }
  };
  const toggleSecret = (id: string) => setShowSecret((s) => ({ ...s, [id]: !s[id] }));
  const toProduction = mode === "production";

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <Alert tone="info" icon={<Info className={`mt-0.5 ${ICON}`} aria-hidden="true" />} title="Las llaves de Siigo las configura Administración en el servidor.">
        Este formulario no las guarda. Solo se piden para «Probar conexión con Siigo». Para cambiar el modo no hace falta escribirlas.
      </Alert>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3" onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) { e.preventDefault(); void handleTest(); } }}>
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
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />Ya está en el servidor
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
        <EmissionModeCards mode={mode} initialMode={initialMode} disabled={isSubmitting} onChange={setMode} />
      </fieldset>

      <div className="flex gap-3">
        <Button type="submit" variant="primary" size="lg" disabled={isSubmitting || !canSave} className="flex-1">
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

      <ConfirmDialog
        open={pending !== null}
        title={toProduction ? "¿Pasar a Producción?" : "¿Volver a Pruebas?"}
        tone={toProduction ? "primary" : "danger"}
        summary={<ModeChangeSummary toProduction={toProduction} />}
        consequence={toProduction ? undefined : (
          <><b>Las facturas que se emitan desde ahora no llegarán a la DIAN y no tendrán validez legal.</b> Las notas crédito seguirán yendo a la DIAN. Aplica a todos los puestos. Úselo solo si Administración se lo pidió.</>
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
