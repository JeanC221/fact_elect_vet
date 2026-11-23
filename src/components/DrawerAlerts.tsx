"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pencil } from "lucide-react";
import type { QuickEditDetail } from "@/mappers/consultationQueue";
import type { UnmappedItem } from "@/mappers/provetToSiigo";
import type { EmissionGate } from "@/mappers/emissionModeState";
import { PROVET_CHANGED_TEXT, type DrawerRowStatus } from "@/mappers/drawerRowStatus";
import type { EditLockSnapshot } from "@/hooks/editLockController";
import { EmissionModeBanner } from "./EmissionModeBanner";
import { EditLockNotice } from "./EditLockNotice";
import { Button } from "./ui/Button";
import { Alert } from "./ui/Alert";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";
import { DrawerDataAlerts } from "./DrawerDataAlerts";

const WARN_ICON = <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />;
const ROW_ALERT = { amber: "warn", red: "err", green: "ok" } as const;

/** «No sabemos si la factura se creó. No la vuelva…» → the first sentence as a title and the rest as its text. */
export function splitFirstSentence(text: string): { title: string; rest: string } {
  const i = text.indexOf(". ");
  return i === -1 ? { title: text.replace(/\.$/, ""), rest: "" } : { title: text.slice(0, i), rest: text.slice(i + 2) };
}

export interface DrawerAlertsProps {
  detail: QuickEditDetail;
  isSubmitting: boolean;
  isAdmin: boolean;
  /** Emission outcome: message, the vendor's own text, and how the drawer classifies it (rejected / held / unknown). */
  errorMessage: string | null;
  errorDetail?: string | null;
  errorSeverity: "error" | "warning";
  rejected: boolean;
  held: boolean;
  outcomeUnknown: boolean;
  quickFix?: { label: string };
  onFix: () => void;
  lock?: EditLockSnapshot & { takeover: () => void; dismissNotice: () => void };
  rowStatus: DrawerRowStatus | null;
  providerChanged: boolean;
  onProviderReviewed: () => void;
  gate: EmissionGate;
  isRetryingMode: boolean;
  onRetryMode?: () => void;
  missingFallback: boolean;
  unmappedItems: readonly UnmappedItem[];
  missingSiigoSettings: boolean;
  documentTypeId?: number;
  sellerId?: number;
  itemsTotal: number;
  netConfirmed: boolean;
  onNetConfirmed: (checked: boolean) => void;
  onClose: () => void;
  paymentMode?: InvoicePaymentMode;
}

/** Notices above the form (CF6: moved out of `QuickEditDrawer` unchanged). Presentation only: every decision comes from props. */
export function DrawerAlerts(p: DrawerAlertsProps) {
  const { detail, isSubmitting, isAdmin, errorMessage, errorDetail, rejected, held, rowStatus, providerChanged } = p;
  // The error sits at the top of the body while the button is in the fixed footer: bring it into view when it appears.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (errorMessage) errorRef.current?.scrollIntoView?.({ block: "nearest" }); }, [errorMessage]);

  return (
    <>
      <div ref={errorRef} className="flex flex-col gap-3 empty:hidden">
        {errorMessage && rejected && (
          <Alert tone="err" icon={WARN_ICON} title={splitFirstSentence(errorMessage).title}>
            {errorDetail && (
              <div data-testid="dian-text" className="mt-1.5 rounded-md border border-status-rejected-border bg-pure-white px-2.5 py-2 text-[13px] text-slate-text">
                <div className="text-xs font-semibold text-muted">Mensaje de la DIAN (textual)</div>
                <code className="break-words">{errorDetail}</code>
              </div>
            )}
            <p className="mt-1.5"><b>Qué hacer:</b> {splitFirstSentence(errorMessage).rest}</p>
          </Alert>
        )}
        {errorMessage && !rejected && p.outcomeUnknown && (
          <Alert tone="warn" icon={WARN_ICON} title={splitFirstSentence(errorMessage).title}>
            {splitFirstSentence(errorMessage).rest}
            <p className="mt-1.5"><b>Qué hacer:</b> cierre este panel. La fila dirá «Facturada» o volverá a «Por facturar». Si en 30 minutos sigue «Resultado sin confirmar», avise al área que corresponde.</p>
          </Alert>
        )}
        {errorMessage && !rejected && !p.outcomeUnknown && (
          <Alert
            tone={p.errorSeverity === "warning" ? "warn" : "err"}
            icon={WARN_ICON}
            title={errorMessage}
            actions={p.quickFix && !held ? <Button variant="secondary" size="sm" onClick={p.onFix}><Pencil className="h-3.5 w-3.5" aria-hidden="true" />{p.quickFix.label}</Button> : undefined}
            detail={errorDetail && !held ? errorDetail : undefined}
            detailLabel="Mensaje de Siigo (textual)"
          />
        )}
      </div>
      {p.lock && <EditLockNotice status={p.lock.status} holder={p.lock.holder} onClose={p.onClose} onTakeover={p.lock.takeover} onDismiss={p.lock.dismissNotice} />}
      {rowStatus && !(rejected && rowStatus.tone === "red") && (
        <div data-testid="row-status-banner" data-tone={rowStatus.tone}>
          <Alert
            tone={ROW_ALERT[rowStatus.tone]}
            icon={rowStatus.tone === "green" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : rowStatus.tone === "amber" ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : WARN_ICON}
            title={rowStatus.tone === "green" ? "Ya está facturada" : rowStatus.tone === "amber" ? "No la emita todavía" : "No se puede emitir esta consulta"}
            actions={rowStatus.offerClose ? <Button variant="primary" size="sm" onClick={p.onClose} disabled={isSubmitting}>Cerrar</Button> : undefined}
          >
            {rowStatus.text}
          </Alert>
        </div>
      )}
      {providerChanged && (
        <div data-testid="provet-changed-notice">
          <Alert
            tone="warn"
            icon={WARN_ICON}
            title="Provet cambió esta consulta"
            actions={<Button variant="secondary" size="sm" onClick={p.onProviderReviewed} disabled={isSubmitting}><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Ya revisé los datos</Button>}
          >
            {PROVET_CHANGED_TEXT}
          </Alert>
        </div>
      )}
      <EmissionModeBanner gate={p.gate} isRetrying={p.isRetryingMode} onRetry={p.onRetryMode} />
      <DrawerDataAlerts detail={detail} isSubmitting={isSubmitting} isAdmin={isAdmin} missingFallback={p.missingFallback} unmappedItems={p.unmappedItems} missingSiigoSettings={p.missingSiigoSettings} documentTypeId={p.documentTypeId} sellerId={p.sellerId} itemsTotal={p.itemsTotal} netConfirmed={p.netConfirmed} onNetConfirmed={p.onNetConfirmed} paymentMode={p.paymentMode} />
    </>
  );
}
