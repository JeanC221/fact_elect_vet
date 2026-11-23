"use client";

import { submittingTitle } from "@/mappers/uxPulido";
import { Loader2, Send } from "lucide-react";
import type { EmissionGate } from "@/mappers/emissionModeState";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";

const TONE = {
  amber: "border-status-draft-border bg-status-draft-bg text-status-draft-text",
  red: "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text",
  green: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text",
} as const;

/** E-06, E-08, E-11 — the button's text when something other than the form keeps it off; `null` = the form decides. */
export function drawerBlockedLabel(i: { rowStatus: { tone: string } | null; rejected: boolean; providerChanged: boolean; gate: EmissionGate }): string | null {
  const { gate } = i;
  if (i.rowStatus) return i.rowStatus.tone === "green" ? "No se puede emitir: ya está facturada" : "No se puede emitir ahora";
  if (i.rejected) return "Rechazada: se corrige en Siigo Nube";
  if (i.providerChanged) return "Revise los datos antes de emitir";
  if (gate.canEmit) return null;
  if (gate.reason === "loading") return "Verificando el modo…";
  if (gate.reason === "catalog_loading") return "Cargando el catálogo de Siigo…";
  return gate.reason === "catalog_missing" || gate.reason === "catalog_unconfirmed" ? "Bloqueado: catálogo de Siigo sin confirmar" : "Bloqueado hasta confirmar el modo";
}

const ALERT_TARGETS: ReadonlySet<string> = new Set(["qe-unmapped", "qe-fallback", "qe-settings"]);

export interface DrawerReason { label: string; target: string; fiscal?: boolean }

export interface DrawerFooterProps {
  held: boolean;
  isSubmitting: boolean;
  retryAttempt: number;
  maxRetries: number;
  /** What replaces the button text when something other than the form keeps it off (E-06, E-08, E-11). */
  blockedLabel: string | null;
  /** E-02: form-fixable reasons from `emissionBlockers` (one link per label). */
  reasons: readonly DrawerReason[];
  zeroTotal: boolean;
  canSubmit: boolean;
  /** «Crear cliente y emitir» for a new customer (decision 8). */
  createsCustomer: boolean;
  retrying: boolean;
  gate: EmissionGate;
  onGoTo: (r: DrawerReason) => void;
  onSubmit: () => void;
  onClose: () => void;
}

/**
 * Plan CF · CF7 — the drawer's footer, moved out of `QuickEditDrawer.tsx`. Option B: the button carries no amount
 * («Total factura» is the drawer's one price), the «Total · Pagado · Cuadra» summary and «Esc cierra» are gone
 * (Esc still closes). The button's state comes from the caller's `emissionBlockers`; nothing is decided here.
 */
export function DrawerFooter(p: DrawerFooterProps) {
  if (p.held) return <Button variant="primary" size="lg" block onClick={p.onClose}>Cerrar el panel</Button>;
  if (p.isSubmitting) return (
    <>
      <Alert tone="info" icon={<Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />} title={submittingTitle(p.gate.modeConfirmed && p.gate.mode === "production")}>
        {p.retryAttempt > 0 && <>Siigo está ocupado. Reintentando: intento {p.retryAttempt} de {p.maxRetries}. </>}
        Puede tardar hasta 2 minutos. No cierre el panel ni recargue.
      </Alert>
      <Button variant="primary" size="lg" block disabled><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Emitiendo…</Button>
    </>
  );
  const { gate } = p;
  // Reasons whose alert sits at the top of the drawer (unmapped items, fallback, Siigo settings) are not listed twice.
  const reasons = p.reasons.filter((r) => !ALERT_TARGETS.has(r.target));
  // «Modo sin verificar» is already the blocked button label and the mode banner: show the footer mode only when it adds something.
  const showMode = gate.modeConfirmed;
  const modeText = !gate.modeConfirmed ? "Modo sin verificar" : gate.mode === "production" ? "Producción" : "Pruebas";
  const modeTone = !gate.modeConfirmed ? TONE.red : gate.mode === "production" ? TONE.green : TONE.amber;
  const label = p.retrying ? "Reintentar emisión" : p.createsCustomer ? "Crear cliente y emitir" : "Emitir factura";
  return (
    <>
      {!p.blockedLabel && (reasons.length > 0 || p.zeroTotal) && (
        <div role="status" data-testid="missing-reasons" className={`rounded-md border px-2.5 py-2 text-[13px] ${TONE.amber}`}>
          <div className="font-semibold">Para emitir falta:</div>
          <div className="text-xs">
            {p.zeroTotal && <span>Total $ 0 · nada que facturar{reasons.length > 0 && " · "}</span>}
            {reasons.map((r, i) => (
              <span key={r.label}>{i > 0 && " · "}<button type="button" onClick={() => p.onGoTo(r)} className="underline">{r.label}</button></span>
            ))}
          </div>
        </div>
      )}
      <Button variant="primary" size="lg" block data-testid="emit-button" onClick={() => p.canSubmit && p.onSubmit()} disabled={!p.canSubmit}>
        {p.blockedLabel ?? <><Send className="h-4 w-4" aria-hidden="true" />{label}</>}
      </Button>
      {showMode && (
        <div className="flex items-center gap-1 whitespace-nowrap text-xs text-muted">
          Modo: <span data-testid="footer-mode" className={`rounded-md border px-1.5 py-0.5 font-semibold ${modeTone}`}>{modeText}</span>
        </div>
      )}
    </>
  );
}
