"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, AlertTriangle, CheckCircle2, Loader2, LogOut } from "lucide-react";
import Link from "next/link";
import { logoutAction } from "@/app/actions";
import { CredentialsForm } from "@/components/CredentialsForm";
import { EmissionModeBadge } from "@/components/EmissionModeTag";
import { Alert } from "@/components/ui/Alert";
import { AyudaBoton } from "@/components/AyudaBoton";
import { Button, buttonClasses } from "@/components/ui/Button";
import { DesktopOnlyNotice } from "@/components/ui/DesktopOnlyNotice";
import { NavBar } from "@/components/NavBar";
import { Toast, ToastRegion } from "@/components/ui/Toast";
import {
  connectionTestOutcome,
  credentialsSchema,
  parseCredentialsConfig,
  serializeCredentialsConfig,
  type ConnectionTestOutcome,
  type Credentials,
  type CredentialsConfig,
  type EnvironmentMode,
} from "@/mappers/credentials";
import { emissionModeTag } from "@/mappers/emissionModeState";
import { buildModePutBody, modeSaveResult, readServerExpectation } from "@/mappers/emissionModeExpected";
import { apiRequest } from "@/services/apiClient";

const STORAGE_KEY = "fact_vet.credentialsConfig";
const FIELD_KEYS: (keyof Credentials)[] = [
  "partnerId",
  "username",
  "accessKey",
];

const emptyConfigured = (): Record<string, boolean> =>
  Object.fromEntries(FIELD_KEYS.map((k) => [k, false]));

export default function CredentialsPage() {
  const [mode, setMode] = useState<EnvironmentMode>("sandbox");
  const [configured, setConfigured] = useState<Record<string, boolean>>(emptyConfigured);
  const [loaded, setLoaded] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const dismissToast = useCallback(() => setToast(null), []);
  const [readWarning, setReadWarning] = useState(false);
  // PC5 (H-2): lo que el servidor tenía al leer (`null` = sin fila). `undefined` = no se pudo leer: «Guardar» queda deshabilitado.
  // Nunca sale de la copia de localStorage.
  const [expectedMode, setExpectedMode] = useState<EnvironmentMode | null | undefined>(undefined);

  // Lee el modo del servidor. Tras un 409 se vuelve a llamar para mostrar el modo vigente.
  const loadFromServer = useCallback(async () => {
    try {
      const { ok, status, data } = await apiRequest("/api/emission-mode", { cache: "no-store" });
      const read = ok ? readServerExpectation(data) : null;
      if (status === 503) {
        // Storage read genuinely failed — do NOT treat this as "confirmed
        // sandbox". Fall through to the local cache below and warn.
        setReadWarning(true);
      } else if (read) {
        setReadWarning(false);
        setMode(read.mode);
        setConfigured(read.config.configured);
        setExpectedMode(read.expectedMode);
        window.localStorage.setItem(STORAGE_KEY, serializeCredentialsConfig(read.config));
        setLoaded(true);
        return;
      }
    } catch { /* network error → fall back to local cache below */ }
    setExpectedMode(undefined); // sin lectura del servidor no hay `expectedMode`: «Guardar» queda deshabilitado
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const parsed = parseCredentialsConfig(stored);
        setMode(parsed.mode);
        setConfigured(parsed.configured);
      } catch {
        // corrupt blob → keep seeded sandbox defaults
      }
    }
    setLoaded(true);
  }, []);

  useEffect(() => { void loadFromServer(); }, [loadFromServer]);

  const handleSave = useCallback(
    async (values: Credentials, nextMode: EnvironmentMode) => {
      // Validate formats before recording the configured flags.
      credentialsSchema.parse(values);
      const nextConfigured: Record<string, boolean> = Object.fromEntries(
        FIELD_KEYS.map((k) => [k, values[k].trim().length > 0 || Boolean(configured[k])]),
      );
      const config: CredentialsConfig = {
        mode: nextMode,
        configured: nextConfigured,
        updatedAt: new Date().toISOString(),
      };

      // Only a 2xx from the server counts: the mode lives in Postgres, and a
      // toast claiming "Producción" after a failed PUT is how a cutover goes
      // wrong silently. Nothing local changes unless the server stored it.
      if (expectedMode === undefined) return; // el botón ya está deshabilitado; defensa de la ruta del servidor
      const response = await apiRequest("/api/emission-mode", {
        method: "PUT",
        body: buildModePutBody(config, expectedMode),
      }).catch(() => null);
      const outcome = modeSaveResult(response, nextMode);
      if (outcome.saved) {
        window.localStorage.setItem(STORAGE_KEY, serializeCredentialsConfig(config));
        setMode(nextMode);
        setConfigured(nextConfigured);
        setExpectedMode(nextMode);
      } else if (outcome.conflict) {
        await loadFromServer(); // PC5: 409 ⇒ mostrar el modo vigente del servidor; nada local cambia con el intento
      }
      setToast({ ok: outcome.saved, text: outcome.message });
    },
    [configured, expectedMode, loadFromServer],
  );

  // Live credential validation: POSTs values to /api/credentials/health (never persisted).
  // The route tells «Siigo rejected the keys» (auth_failed) from «Siigo does not answer»; the form shows each one.
  const handleTestConnection = useCallback(async (values: Credentials): Promise<ConnectionTestOutcome> => {
    try {
      const response = await apiRequest<{ ok?: boolean; error?: { code?: string } }>("/api/credentials/health", {
        method: "POST",
        body: values,
      });
      return connectionTestOutcome(response);
    } catch {
      return connectionTestOutcome(null);
    }
  }, []);

  // Until the server answers there is no mode to show; a 503 keeps the local copy but the tag stays «sin confirmar».
  const tag = emissionModeTag(loaded && !readWarning ? mode : null);

  return (
    <main className="flex h-screen w-screen flex-col gap-3 overflow-hidden bg-cool-grey p-3 max-sm:p-0">
      {/* T16 (R-08): bajo 640 px solo el aviso; el formulario decide si se emite en real y no se usa en el celular. */}
      <div className="flex min-h-0 flex-1 flex-col sm:hidden">
        <NavBar />
        <div className="flex flex-1 items-start justify-center overflow-y-auto p-4">
          <DesktopOnlyNotice title="Credenciales se cambia desde un computador">
            Aquí se configuran las claves de Siigo y si la app factura en <b>Pruebas</b> o en <b>Producción</b>. En una pantalla tan pequeña es fácil equivocarse, y el error afecta facturas reales. Ábrala en un computador o en una tablet.
          </DesktopOnlyNotice>
        </div>
      </div>
      <header className="flex items-center gap-3 max-sm:hidden">
        <Link href="/" className={buttonClasses({ variant: "secondary", size: "sm" })}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Inicio
        </Link>
        <h1 className="text-lg font-semibold text-slate-text">Credenciales y modo de emisión</h1>
        <span className="flex-1" />
        <AyudaBoton pantalla="credenciales" />
        <EmissionModeBadge tag={tag} />
        <form action={logoutAction}>
          <Button type="submit" variant="secondary" size="sm">
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Cerrar sesión
          </Button>
        </form>
      </header>
      <div className="scrollbar-thin flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto max-sm:hidden">
        {readWarning && (
          <div className="w-full max-w-[640px]">
            <Alert tone="warn" icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="No se pudo confirmar el modo en el servidor">
              Se muestra el último modo que vio este equipo; puede no ser el actual. No cambie el modo hasta que se confirme.{" "}
              <b>Actualice la página</b> en un minuto.
            </Alert>
          </div>
        )}
        <section className="w-full max-w-[640px] rounded-md border border-grid-line bg-pure-white p-4">
          {loaded ? (
            <CredentialsForm key={`${mode}:${expectedMode}`} initialMode={mode} canSave={expectedMode !== undefined && !readWarning} configuredMap={configured} onSave={handleSave} onTestConnection={handleTestConnection} />
          ) : (
            <div aria-busy="true" className="space-y-3">
              <p role="status" className="flex items-center gap-2 text-[13px] text-muted">
                <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> Consultando el modo actual…
              </p>
              {["w-3/5 h-3", "w-[90%] h-[34px]", "w-1/2 h-3", "w-[90%] h-[34px]", "w-full h-[70px]"].map((c, i) => (
                <div key={i} aria-hidden="true" className={`rounded-md bg-grid-line motion-safe:animate-pulse ${c}`} />
              ))}
            </div>
          )}
        </section>
      </div>
      {toast && (
        <ToastRegion>
          <Toast
            tone={toast.ok ? "ok" : "err"}
            icon={toast.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
            title={toast.text}
            onDismiss={dismissToast}
          />
        </ToastRegion>
      )}
    </main>
  );
}
