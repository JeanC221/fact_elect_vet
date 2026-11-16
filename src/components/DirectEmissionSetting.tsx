"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";

/** Server switch `DIRECT_EMISSION_ENABLED` as the settings page learned it: `loading` and `unknown` are never «on». */
export type DirectEmissionServerState = "loading" | "on" | "off" | "unknown";

interface DirectEmissionSettingProps {
  /** `catalog_mapping.direct_emission_enabled`; `undefined` (a mapping from before D3b) is off. */
  enabled: boolean | undefined;
  server: DirectEmissionServerState;
  onChange: (enabled: boolean) => void;
  /** Test seam: starts with the switch-off confirmation open. */
  initialPending?: boolean;
}

const HELP = "Muestra el botón Facturar en las filas listas. Apagarlo deja solo Revisar y facturar.";

/**
 * Plan D · D5b (§2.2) — the admin switch for «Facturar» in the queue. The whole settings page is
 * admin-only (`src/proxy.ts`), so no role check here. Turning on needs no confirmation (it only
 * shows a button); turning off asks inline. Without a confirmed server switch the box is disabled
 * and unchecked: the effective state is off, and the page never assumes «on».
 */
export function DirectEmissionSetting({ enabled, server, onChange, initialPending = false }: DirectEmissionSettingProps) {
  const [pending, setPending] = useState(initialPending);
  const available = server === "on";
  const checked = available && enabled === true;

  return (
    <section className="flex flex-col gap-2 rounded-md border border-grid-line bg-pure-white p-4">
      <h2 className="border-b border-grid-line pb-2 text-base font-semibold text-slate-text">Facturar directo desde la cola</h2>
      <label className={`flex items-center gap-2 text-[13px] ${available ? "text-slate-text" : "text-muted"}`}>
        <input
          type="checkbox"
          checked={checked}
          disabled={!available}
          aria-describedby="direct-emission-help"
          onChange={() => {
            if (checked) setPending(true);
            else onChange(true);
          }}
        />
        Facturar directo desde la cola
      </label>
      <p id="direct-emission-help" className="text-[13px] text-muted">{HELP}</p>
      {server === "off" && (
        <Alert tone="info" title="No disponible en este servidor">
          Pídale a quien administra el sistema que lo habilite. Mientras tanto la cola usa solo Revisar y facturar.
        </Alert>
      )}
      {server === "unknown" && (
        <Alert tone="warn" title="No se pudo comprobar el servidor">
          Recargue la página para volver a intentarlo. Mientras tanto la cola usa solo Revisar y facturar.
        </Alert>
      )}
      {pending && checked && (
        <Alert
          tone="warn"
          icon={<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          title="¿Apagar «Facturar directo»?"
          actions={
            <>
              <Button variant="secondary" size="sm" onClick={() => { onChange(false); setPending(false); }}>Sí, apagar</Button>
              <Button variant="ghost" size="sm" onClick={() => setPending(false)}>Cancelar</Button>
            </>
          }
        >
          La cola deja de mostrar Facturar en menos de un minuto. Aplica a todos los puestos cuando guarde.
        </Alert>
      )}
    </section>
  );
}
