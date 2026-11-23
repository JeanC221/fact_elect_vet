"use client";

import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import type { CustomerSelector } from "@/mappers/drawerCustomerView";
import { applyDocumentOverride, FINAL_CONSUMER_PATCH, isFinalConsumerForm, restoreProvetDocument } from "@/mappers/documentOverride";
import type { useDrawerCustomer } from "@/hooks/useDrawerCustomer";
import { DrawerCustomerBlock } from "./DrawerCustomerBlock";
import { DrawerCustomerFields } from "./DrawerCustomerFields";
import { customerFoldOpen, DrawerCustomerFold } from "./DrawerCustomerFold";

const OPTIONS: ReadonlyArray<readonly [CustomerSelector, string]> = [["Person", "Persona"], ["Company", "Empresa"], ["FinalConsumer", "Consumidor final"]];
const joinNames = (a?: string, b?: string): string => `${a ?? ""} ${b ?? ""}`.trim();
type Form = (prev: QuickEditFormValues) => QuickEditFormValues;

export interface DrawerCustomerSectionProps {
  customer: ReturnType<typeof useDrawerCustomer>;
  values: QuickEditFormValues;
  provet: QuickEditFormValues;
  /** Errors to show now (the drawer decides when, H10 / E-02). */
  errors: Record<string, string>;
  editingDocument: boolean;
  /** CP4: the person's last choice for the folded «Cliente nuevo» block (`null` = untouched). */
  customerOpen: boolean | null;
  onCustomerOpen: (open: boolean) => void;
  disabled: boolean;
  onEditDocument: (editing: boolean) => void;
  replace: (fn: Form) => void;
  onTouch: (key: string) => () => void;
}

/**
 * Plan CF · CF7 — «Se factura a»: the Persona / Empresa / Consumidor final selector (H9: «Consumidor final» applies the
 * same `FINAL_CONSUMER_PATCH`), the customer block and its editable fields. While ✎ is on, a document change goes
 * through `applyDocumentOverride` (decision 11: name, e-mail and address are emptied). Nothing here blocks.
 */
export function DrawerCustomerSection({ customer, values, provet, errors, editingDocument, customerOpen, onCustomerOpen, disabled, onEditDocument, replace, onTouch }: DrawerCustomerSectionProps) {
  const { view, selector, warnings, origins, retry } = customer;
  // CP4: only a new customer folds; every other state keeps today's block.
  const fold = view.state === "new";
  const open = !fold || customerFoldOpen(customerOpen, view);
  const choose = (t: CustomerSelector) => {
    onEditDocument(false);
    if (t === "FinalConsumer") return replace((prev) => ({ ...prev, ...FINAL_CONSUMER_PATCH }));
    // Provet's own document is already the generic one (counter sale): open the document instead of restoring it.
    const generic = isFinalConsumerForm(provet);
    if (generic && selector === "FinalConsumer") onEditDocument(true);
    replace((prev) => {
      const from = !isFinalConsumerForm(prev) ? prev : generic ? applyDocumentOverride(prev, { identificationType: prev.identificationType, identificationNumber: "" }) : restoreProvetDocument(prev, provet);
      return { ...from, personType: t, name: t === "Person" ? joinNames(from.firstName, from.lastName) : from.name };
    });
  };
  const restore = () => { onEditDocument(false); replace((prev) => restoreProvetDocument(prev, provet)); };
  const changeDocument = (patch: Partial<QuickEditFormValues>) => replace((prev) => applyDocumentOverride(prev, {
    identificationType: patch.identificationType ?? prev.identificationType, identificationNumber: patch.identificationNumber ?? prev.identificationNumber,
  }));
  const change = (patch: Partial<QuickEditFormValues>) => {
    if (editingDocument && ("identificationType" in patch || "identificationNumber" in patch)) return changeDocument(patch);
    replace((prev) => ({ ...prev, ...patch }));
  };
  const editDocument = () => {
    onEditDocument(true);
    setTimeout(() => document.getElementById("qe-identificationNumber")?.focus(), 0);
  };
  return (
    <>
      <div role="radiogroup" aria-label="Tipo de cliente" className="flex flex-wrap gap-4">
        {OPTIONS.map(([t, label]) => (
          <label key={t} className="flex items-center gap-1.5 text-sm text-slate-text">
            <input type="radio" name="personType" checked={selector === t} onChange={() => choose(t)} disabled={disabled} />{label}
          </label>
        ))}
      </div>
      {fold && <DrawerCustomerFold view={view} open={open} name={values.personType === "Company" ? values.name : joinNames(values.firstName, values.lastName)} documentLabel={`${values.identificationType} ${values.identificationNumber}`} onToggle={() => onCustomerOpen(!open)} />}
      <div id="qe-customer-body" data-testid={fold ? "customer-fold-body" : undefined} hidden={fold && !open}>
        <DrawerCustomerBlock view={view} editingDocument={editingDocument} disabled={disabled} onRetry={retry} onEditDocument={editDocument} onDocumentChange={changeDocument} onRestoreProvet={restore} folded={fold}>
          <DrawerCustomerFields view={view} values={values} errors={errors} warnings={warnings} origins={view.state === "new" || view.state === "unconfirmed" ? origins : {}} disabled={disabled} onChange={change} onTouch={onTouch} folded={fold} />
        </DrawerCustomerBlock>
      </div>
    </>
  );
}
