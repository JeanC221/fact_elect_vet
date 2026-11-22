import { ChevronDown, ChevronUp } from "lucide-react";
import type { DrawerCustomerView } from "@/mappers/drawerCustomerView";
import { Badge } from "./ui/Badge";

/**
 * Plan CP · CP4 — a new customer's block folds to one line when everything is green. A field with an error keeps it
 * open (a fold never hides an error); otherwise the person's last choice (`userOpen`) wins, closed by default.
 */
export const customerFoldOpen = (userOpen: boolean | null, view: DrawerCustomerView): boolean => view.errorFields.length > 0 || (userOpen ?? false);

export interface DrawerCustomerFoldProps {
  view: DrawerCustomerView;
  open: boolean;
  name: string;
  documentLabel: string;
  onToggle: () => void;
}

/** The always-visible summary of the folded customer block: badge, name, document and the ✓/✗ chips. Presentation only. */
export function DrawerCustomerFold({ view, open, name, documentLabel, onToggle }: DrawerCustomerFoldProps) {
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} aria-controls="qe-customer-body" data-testid="customer-fold"
      className={`flex w-full flex-col gap-1.5 rounded-md border bg-pure-white px-2.5 py-2 text-left ${view.errorFields.length > 0 ? "border-danger" : "border-grid-line"}`}>
      <span className="flex min-w-0 items-center gap-2">
        <Badge tone="info">{view.badge.label}</Badge>
        <b className="min-w-0 flex-1 truncate text-[13px] text-slate-text" title={name}>{name}</b>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-clinical-blue">{open ? "ocultar" : "ver datos"}<Chevron className="h-3 w-3" aria-hidden="true" /></span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-muted">{documentLabel}</span>
        {view.chips.map((c) => (<Badge key={c.key} tone={c.ok ? "ok" : "err"}>{c.ok ? "✓" : "✗"} {c.label}</Badge>))}
      </span>
    </button>
  );
}
