"use client";

import { useEffect, useRef, useState } from "react";
import type { QuickEditDetail, QuickEditFormValues } from "@/mappers/consultationQueue";
import { initialAddress, initialValues, withPaymentMode, type FiscalDefaults } from "@/mappers/emissionEligibility";
import { differsFromProvet } from "@/mappers/quickEditDirty";
import { detailSignature } from "@/mappers/drawerRowStatus";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";

/**
 * The drawer's form state, moved out of `QuickEditDrawer.tsx` by Plan CF · CF7 with the same behaviour: it resets when
 * another row opens and a late load of the admin defaults only fills what is still at the old default.
 */
export function useQuickEditForm(detail: QuickEditDetail | null, defaults: FiscalDefaults, paymentMode: InvoicePaymentMode | undefined, initialFocus?: { target: string }) {
  const [typed, setTyped] = useState<QuickEditFormValues>(() => initialValues(detail, defaults));
  // UX2 (F-05): the form as this panel opened, with the same late default fill; a later poll of Provet never moves it.
  const [opened, setOpened] = useState<QuickEditFormValues>(typed);
  const [isEditingAmount, setIsEditingAmount] = useState(false);
  // E-02: a field's error shows once the person leaves it or taps a reason link (a new customer's on open: CF7, H10).
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [attempted, setAttempted] = useState(!!initialFocus);
  const [editingDocument, setEditingDocument] = useState(false);
  // H11: fields of an existing customer the person asked to see (a quick fix pointing at a hidden field).
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  // CP4: the person's choice for the folded «Cliente nuevo» block (null = untouched: closed unless a field has an error).
  const [customerOpen, setCustomerOpen] = useState<boolean | null>(null);
  const [itemsOpen, setItemsOpen] = useState<boolean | null>(null);
  // M.5 (E13): amounts the panel opened (or the user last accepted) with; a later poll that differs raises the notice.
  const [reviewedSignature, setReviewedSignature] = useState<string | null>(detailSignature(detail));
  // The fiscal responsibility last filled in from the admin default (to tell it apart from a user's choice).
  const appliedFiscal = useRef(typed.fiscalResponsibility);
  useEffect(() => {
    const next = initialValues(detail, defaults);
    appliedFiscal.current = next.fiscalResponsibility;
    setTyped(next);
    setOpened(next);
    setIsEditingAmount(false);
    setTouched(new Set());
    setAttempted(!!initialFocus);
    setEditingDocument(false);
    setRevealed(new Set());
    setItemsOpen(null);
    setCustomerOpen(null);
    if (initialFocus) setTimeout(() => document.getElementById(initialFocus.target)?.focus(), 0);
    setReviewedSignature(detailSignature(detail));
  }, [detail?.id]);
  // The defaults load with the mapping (and reload on a `storage` event): a late load only fills a city still empty and a
  // responsibility still at the old default — it never resets the rest of the form (`/code-review` of 9.10, #1).
  useEffect(() => {
    const fill = initialAddress(detail, defaults);
    const previousDefault = appliedFiscal.current;
    appliedFiscal.current = fill.fiscalResponsibility;
    const apply = (prev: QuickEditFormValues): QuickEditFormValues => ({
      ...prev,
      cityKey: prev.cityKey || fill.cityKey,
      fiscalResponsibility: prev.fiscalResponsibility === previousDefault ? fill.fiscalResponsibility : prev.fiscalResponsibility,
    });
    setTyped(apply);
    setOpened(apply);
  }, [defaults.defaultCity, defaults.defaultFiscalResponsibility]);

  const provet = initialValues(detail, defaults);
  return {
    // P4/A2 · T9: in credit mode the method is the fixed label of the history row (never decides: the server does, T6).
    values: withPaymentMode(typed, paymentMode),
    /** The form exactly as Provet filled it: what «Volver al de Provet» restores. */
    provet,
    /** UX2 (F-05): what was typed differs from the form as the panel opened ⇒ closing asks before discarding it. */
    dirty: differsFromProvet(typed, opened),
    update: (patch: Partial<QuickEditFormValues>) => setTyped((prev) => ({ ...prev, ...patch })),
    replace: (fn: (prev: QuickEditFormValues) => QuickEditFormValues) => setTyped(fn),
    touched, touch: (key: string) => () => setTouched((prev) => (prev.has(key) ? prev : new Set(prev).add(key))),
    attempted, setAttempted, isEditingAmount, setIsEditingAmount, editingDocument, setEditingDocument,
    revealed, reveal: (key: string) => { setCustomerOpen(true); setRevealed((prev) => (prev.has(key) ? prev : new Set(prev).add(key))); },
    customerOpen, setCustomerOpen,
    itemsOpen, setItemsOpen, reviewedSignature, setReviewedSignature,
  };
}
