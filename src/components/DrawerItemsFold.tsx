import { AlertTriangle, ChevronDown, ChevronRight } from "lucide-react";
import type { QuickEditDetail } from "@/mappers/consultationQueue";
import { Badge } from "./ui/Badge";
import { drawerMoney } from "./DrawerTotal";

/** Plan CF · CF5 (decision 7) — the lines folded by default: the closed row only counts them. Presentation only; `open` lives in the parent. */
export function DrawerItemsFold({ items, open, unmappedCodes, onToggle }: { items: QuickEditDetail["items"]; open: boolean; unmappedCodes: ReadonlySet<string>; onToggle: () => void }) {
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div className="flex flex-col gap-2">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex h-9 items-center justify-between rounded-md border border-grid-line px-2.5 text-[13px] text-slate-text">
        <b>{items.length === 1 ? "1 ítem" : `${items.length} ítems`}</b>
        <span className="inline-flex items-center gap-1 text-xs text-clinical-blue">{open ? "ocultar" : "ver detalle"}<Chevron className="h-3.5 w-3.5" aria-hidden="true" /></span>
      </button>
      {open && (
        <table className="w-full rounded-md border border-grid-line text-[13px]">
          <thead><tr className="border-b border-grid-line text-left text-[11px] uppercase tracking-wide text-muted"><th className="h-7 px-2 font-semibold">Ítem</th><th className="px-2 text-right font-semibold">Cant.</th><th className="px-2 text-right font-semibold">Valor</th></tr></thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.code} className="border-b border-grid-line">
                <td className="h-9 px-2 text-slate-text">{it.name}{unmappedCodes.has(it.code) && <> <Badge tone="err" icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />}>Sin producto en Siigo</Badge></>}</td>
                <td className="px-2 text-right text-muted">{it.quantity}</td>
                <td className="px-2 text-right font-medium text-slate-text">{drawerMoney(it.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
