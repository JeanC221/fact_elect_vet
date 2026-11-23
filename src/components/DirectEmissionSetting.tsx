"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { DIRECT_EMISSION_CHECKBOX } from "@/mappers/uxPulido";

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

// Plan UX · UX3 (C-01): apagado, la fila dice «Facturar» y abre el panel (`QueueRowActions`, sin `direct`).
const HELP = "Encendido y con la forma de pago a crédito, Facturar emite tras confirmar en la misma fila; en contado la fila muestra solo Revisar y facturar. Apagado, Facturar abre el panel para revisar y emitir.";
const MEANWHILE = "Mientras tanto, Facturar abre el panel para revisar y emitir.";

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
        {DIRECT_EMISSION_CHECKBOX}
      </label>
      <p id="direct-emission-help" className="text-[13px] text-muted">{HELP}</p>
      {server === "off" && (
        <Alert tone="info" title="No disponible en este servidor">
          Pídale a Administración que lo habilite. {MEANWHILE}
        </Alert>
      )}
      {server === "unknown" && (
        <Alert tone="warn" title="No se pudo comprobar el servidor">
          Recargue la página para volver a intentarlo. {MEANWHILE}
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
          En menos de un minuto, Facturar vuelve a abrir el panel en vez de emitir en la fila. Aplica a todos los puestos cuando guarde.
        </Alert>
      )}
    </section>
  );
}
