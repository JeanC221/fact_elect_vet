import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { formatCOP } from "@/mappers/consultationQueue";

interface ReconciliationBarProps {
  consultationTotal: number;
  paidAmount: number;
}

const money = (value: number): string => formatCOP(value).replace("$", "$ ");

/**
 * Live payment-totals reconciliation strip (spec §3).
 * Pure presentational: balanced – green check, mismatch – red alert, with the gap in words.
 */
export function ReconciliationBar({
  consultationTotal,
  paidAmount,
}: ReconciliationBarProps) {
  const difference = Math.round(consultationTotal * 100 - paidAmount * 100) / 100;
  // Under one peso is Provet rounding, not a gap (same tolerance as QuickEditDrawer).
  const balanced = Math.abs(difference) < 1;

  return (
    <div className="grid grid-cols-[1fr_1fr_1.25fr] overflow-hidden rounded-md border border-grid-line text-xs" data-testid="reconciliation-bar">
      <div className="border-r border-grid-line px-2.5 py-2">
        <div className="text-muted">Total de la consulta</div>
        <div className="text-[15px] font-bold text-slate-text">{money(consultationTotal)}</div>
      </div>
      <div className="border-r border-grid-line px-2.5 py-2">
        <div className="text-muted">Pagado</div>
        <div className="text-[15px] font-bold text-slate-text">{money(paidAmount)}</div>
      </div>
      {balanced ? (
        <div className="bg-status-accepted-bg px-2.5 py-2 text-status-accepted-text">
          <div>Diferencia</div>
          <div className="flex items-center gap-1 whitespace-nowrap text-sm font-bold">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Cuadra
          </div>
        </div>
      ) : (
        <div className="bg-status-rejected-bg px-2.5 py-2 text-status-rejected-text">
          <div>Diferencia</div>
          <div className="flex items-center gap-1 whitespace-nowrap text-sm font-bold">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            {difference > 0 ? `Faltan ${money(difference)}` : `Sobran ${money(-difference)}`}
          </div>
        </div>
      )}
    </div>
  );
}
