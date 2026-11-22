import { formatCOP } from "@/mappers/consultationQueue";

/** `$ 85.000`: same format as `formatCOP`, with a space after the sign (E-01). */
export const drawerMoney = (value: number): string => formatCOP(value).replace("$", "$ ");

/** Plan CF · CF5 (decision 7) — the drawer's one price. The button carries no amount. Presentation only. */
export function DrawerTotal({ total }: { total: number }) {
  return (
    <div className="flex items-baseline justify-between border-t border-grid-line pt-2" data-testid="drawer-total">
      <span className="text-xs font-bold uppercase tracking-wide text-muted">Total factura</span>
      <span className="text-lg font-bold text-slate-text">{drawerMoney(total)}</span>
    </div>
  );
}
