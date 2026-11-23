import { AlertTriangle, CheckCircle2, Pencil } from "lucide-react";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";
import { ReconciliationBar } from "./ReconciliationBar";
import { drawerMoney } from "./DrawerTotal";

const INPUT = "h-[34px] w-full rounded-md border border-input-border bg-pure-white px-2.5 text-sm text-slate-text disabled:opacity-50";

export interface DrawerPaymentLedgerProps {
  /** The clinic's mode (Ajustes → Mapeo); absent reads as contado. Only presents: the server decides (T6). */
  mode?: InvoicePaymentMode;
  paymentMethod: string;
  methodOptions: readonly string[];
  methodError?: string;
  /** The medium was missing when the drawer opened: the selector stays, so a wrong pick can be undone (CF7). */
  forceSelector?: boolean;
  total: number;
  paid: number;
  balanced: boolean;
  editingAmount: boolean;
  disabled: boolean;
  onMethodChange: (method: string) => void;
  onMethodBlur?: () => void;
  onPaidChange: (amount: number) => void;
  onEditAmount: (editing: boolean) => void;
}

function Line({ label, children, tone }: { label: string; children: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-baseline gap-2 text-[13px]">
      <span className="text-muted">{label}</span>
      <span className="min-w-4 flex-1 translate-y-[-3px] border-b border-dotted border-grid-line" aria-hidden="true" />
      <span className={`font-semibold ${tone ?? "text-slate-text"}`}>{children}</span>
    </div>
  );
}

/**
 * Plan CF · CF5 (decisions 7, 10; H7, H8) — payment as a ledger: `Forma ····· Crédito|Contado`. Credit adds «Recibo pendiente»
 * and its note; the contado selector shows only when the medium is missing; «Pagado» shows only when it does not match the total.
 * Presentation only: `emissionEligibility.ts` keeps D13/D23. Ids `qe-paymentMethod` / `qe-paidAmount` are the reasons' targets.
 */
export function DrawerPaymentLedger(p: DrawerPaymentLedgerProps) {
  const credit = p.mode === "credito";
  const needsMethod = !credit && (p.paymentMethod === "" || !!p.forceSelector);
  const showPaid = !p.balanced || p.editingAmount;
  return (
    <div className="flex flex-col gap-2 rounded-md border border-grid-line p-2.5" data-testid="payment-ledger">
      <Line label="Forma">{credit ? "Crédito" : "Contado"}</Line>
      {credit && (
        <div className="flex items-center justify-between gap-2">
          <Badge tone="warn">Recibo pendiente</Badge>
          <span className="text-xs text-muted">Después de emitir, registre el abono en Siigo</span>
        </div>
      )}
      {!credit && !needsMethod && <Line label="Medio">{p.paymentMethod}</Line>}
      {needsMethod && (
        <div className="flex flex-col gap-1">
          <label htmlFor="qe-paymentMethod" className="text-[13px] font-semibold text-slate-text">Forma de pago</label>
          <select id="qe-paymentMethod" value={p.paymentMethod} disabled={p.disabled} aria-invalid={p.methodError ? true : undefined} onChange={(e) => p.onMethodChange(e.target.value)} onBlur={p.onMethodBlur} className={INPUT}>
            <option value="">Elija la forma de pago…</option>
            {p.methodOptions.map((m) => (<option key={m} value={m}>{m}</option>))}
          </select>
          {p.methodError && <p className="flex items-center gap-1 text-xs font-semibold text-status-rejected-text"><AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />{p.methodError}</p>}
        </div>
      )}
      {showPaid && (
        p.editingAmount ? (
          <div className="flex items-center gap-1">
            <input id="qe-paidAmount" aria-label="Valor pagado" type="number" min={0} step="0.01" value={p.paid} disabled={p.disabled} onChange={(e) => p.onPaidChange(Math.round(Number(e.target.value) * 100) / 100)} className={INPUT} />
            <Button variant="ghost" size="md" onClick={() => p.onEditAmount(false)} disabled={p.disabled} className="shrink-0"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />Listo</Button>
          </div>
        ) : (
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0 flex-1"><Line label="Pagado" tone="text-status-rejected-text"><span id="qe-paidAmount">{drawerMoney(p.paid)}</span></Line></div>
            <button type="button" onClick={() => p.onEditAmount(true)} disabled={p.disabled} className="inline-flex shrink-0 items-center gap-1 rounded text-xs text-clinical-blue hover:underline disabled:opacity-40"><Pencil className="h-3 w-3" aria-hidden="true" />Cambiar</button>
          </div>
        )
      )}
      {showPaid && <ReconciliationBar consultationTotal={p.total} paidAmount={p.paid} />}
    </div>
  );
}
