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
        <ul className="max-h-[190px] overflow-auto rounded-md border border-grid-line px-2.5 py-1 text-[12.5px] tabular-nums">
          {items.map((it) => (
            <li key={it.code} data-item-row className="flex items-baseline gap-1.5 py-[3px]">
              <span className="min-w-0 max-w-[62%] truncate text-slate-text" title={it.name}>{it.name}</span>
              {unmappedCodes.has(it.code) && <Badge tone="err" icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />}>Sin producto en Siigo</Badge>}
              <span aria-hidden="true" className="min-w-3 flex-1 -translate-y-[3px] border-b border-dotted border-grid-line" />
              <span className="whitespace-nowrap text-muted">{it.quantity} ×</span>
              <span className="min-w-16 whitespace-nowrap text-right font-semibold text-slate-text">{drawerMoney(it.lineTotal)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
