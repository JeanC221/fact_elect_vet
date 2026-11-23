"use client";

import { useState } from "react";
import { ArrowLeft, CircleHelp } from "lucide-react";
import { formatDate, sumQuickEditItems } from "@/mappers/consultationQueue";
import { documentRefText } from "@/mappers/documentNumberView";
import { emissionBlockers, isBalanced } from "@/mappers/emissionEligibility";
import { useQuickEditForm } from "@/hooks/useQuickEditForm";
import { isCustomerField, useDrawerCustomer } from "@/hooks/useDrawerCustomer";
import { detailSignature, drawerRowStatus, providerChangedUnderPanel } from "@/mappers/drawerRowStatus";
import { EMISSION_OUTCOME_UNKNOWN_MESSAGE, showsOutcomeUnknownText, type QuickAction } from "@/services/errorTranslator";
import { pantallaPorId } from "@/content/ayuda";
import { Drawer } from "./ui/Drawer";
import { useDiscardGuard } from "./ui/useDiscardGuard";
import { Button } from "./ui/Button";
import { AyudaContenido } from "./AyudaContenido";
import { AYUDA_BOTON_SM_CLASSES } from "./AyudaBoton";
import { DrawerAlerts } from "./DrawerAlerts";
import { DrawerCustomerSection } from "./DrawerCustomerSection";
import { DrawerPaymentLedger } from "./DrawerPaymentLedger";
import { DrawerItemsFold } from "./DrawerItemsFold";
import { DrawerTotal } from "./DrawerTotal";
import { DrawerFooter, drawerBlockedLabel, type DrawerReason } from "./DrawerFooter";
import { QuickEditNonBillableNote } from "./QuickEditNonBillableNote";
import type { QuickEditDrawerProps } from "./quickEditDrawerProps";


const SECTION = "flex flex-col gap-2";
const SECTION_TITLE = "text-xs font-bold uppercase tracking-wide text-muted";
/** Quick-fix buttons of an error: label and the field they take the cursor to (opening it if hidden, H11). */
const QUICK_FIX: Partial<Record<QuickAction, { label: string; field: string }>> = {
  edit_identification: { label: "Corregir documento", field: "identificationNumber" },
  edit_payments: { label: "Ajustar el pago", field: "paidAmount" }, edit_email: { label: "Corregir el correo", field: "email" },
  reload: { label: "Recargar", field: "" },
};
const DOCUMENT_FIELDS = ["identificationType", "identificationNumber"];
const FISCAL_FIELDS = new Set(["address", "cityKey", "fiscalResponsibility"]);

/** Plan CF · CF7 — the «Facturar» drawer, option B («Resumen y confirmar»). Emission rules: `emissionBlockers` only (E.1). */
export function QuickEditDrawer({ detail, isSubmitting, errorMessage, errorDetail, errorCode = null, errorSeverity = "error", errorQuickAction = "none", onQuickAction, retryAttempt = 0, maxRetries = 5, isAdmin = false, fallbackItemCode, unmappedItems = [], documentTypeId, sellerId, defaultCity, defaultFiscalResponsibility, paymentMode, gate, emissionBlocked = false, isRetryingMode = false, onRetryMode, onClose, onSubmit, lock, rowState = null, queueStateStatus = null, initialFocus, customerIdOnly = false }: QuickEditDrawerProps) {
  const f = useQuickEditForm(detail, { defaultCity, defaultFiscalResponsibility }, paymentMode, initialFocus);
  const { values } = f;
  const discard = useDiscardGuard(f.dirty && !emissionBlocked, onClose); // UX2 (F-05); a held emission closes as before
  // Ayuda (Q2): reemplaza el cuerpo del panel; el formulario sigue montado (solo oculto) y conserva lo escrito.
  const [showHelp, setShowHelp] = useState(false);
  const revealed = f.editingDocument ? new Set([...f.revealed, ...DOCUMENT_FIELDS]) : f.revealed;
  // CE5: `customer.errors` are the ones that block the button (`eligibilityErrors`): with «solo documento» on, not the address, city, responsibility or name halves the body no longer sends.
  const customer = useDrawerCustomer({ values, provet: f.provet, revealed, provetCity: detail?.customer?.city, defaultCity, customerIdOnly });
  const { errors, customerRef } = customer;
  // H10: a new (or existing) customer's errors show on open; «sin confirmar» keeps E-02 (after a touch or a reason link),
  // except address, city and responsibility, whose errors always showed (E-01).
  const eager = f.attempted || customer.view.state !== "unconfirmed";
  const shownErrors = Object.fromEntries(Object.entries(errors).filter(([k]) => eager || FISCAL_FIELDS.has(k) || f.touched.has(k)));
  // C-3(a): against the amount Siigo will actually be charged, never Provet's raw header (C-11/C-15).
  const pending = detail?.provetPending ?? false; // O1: open sale in Provet, no lines read on purpose: no line alerts
  const balanced = detail !== null && (pending || isBalanced(detail, values.paidAmount));
  const currentSignature = detailSignature(detail);
  // E-08: the DIAN refused the invoice just sent from this panel; re-emitting here would duplicate it.
  const rejected = errorCode === "rejected";
  const rowStatus = drawerRowStatus(rowState, queueStateStatus);
  const providerChanged = providerChangedUnderPanel(f.reviewedSignature, currentSignature);
  // E.1 (§22.1): the one emission rule, shared with the queue's direct «Facturar». C-15: the neto checkbox (DrawerDataAlerts) never suffices alone.
  const blockers = detail === null ? null : emissionBlockers({ detail, values, gate, isSubmitting, fallbackItemCode, unmappedItems, documentTypeId, sellerId, emissionBlocked, rowState, queueStateStatus, providerChanged, rejected, customerRef });
  const canSubmit = blockers !== null && blockers.length === 0;
  const zeroTotal = (blockers ?? []).some((b) => b.code === "D24") && values.paidAmount <= 0; // O2: D24's own text, shown where the person looks
  if (detail === null) return null;

  const itemsTotal = sumQuickEditItems(detail.items);
  const payError = (f.attempted || f.touched.has("paymentMethod")) && values.paymentMethod === "" ? "Elija el medio de pago" : undefined;
  // E-02: what keeps the button off and a form edit can fix, from the same blockers as `canSubmit` (one link per label).
  const reasons = (blockers ?? []).filter((b, i, all) => b.label && b.target && all.findIndex((o) => o.label === b.label) === i) as DrawerReason[];
  // D13 has no link of its own; with the footer summary gone (CF7), it still says why the button is off and opens «Pagado».
  if ((blockers ?? []).some((b) => b.code === "D13")) reasons.push({ label: "valor pagado (no cuadra)", target: "qe-paidAmount" });
  const focusField = (key: string) => {
    if (isCustomerField(key)) f.reveal(key);
    if (key === "paidAmount") f.setIsEditingAmount(true);
    setTimeout(() => document.getElementById(`qe-${key}`)?.focus(), 0);
  };
  const goTo = (r: DrawerReason) => { f.setAttempted(true); focusField(r.target.replace(/^qe-/, "")); };
  const held = emissionBlocked;
  const outcomeUnknown = held && (errorCode === null || showsOutcomeUnknownText(errorCode) || errorMessage === EMISSION_OUTCOME_UNKNOWN_MESSAGE);
  const quickFix = QUICK_FIX[errorQuickAction];
  const fixField = () => { onQuickAction?.(errorQuickAction); if (quickFix?.field) focusField(quickFix.field); };
  const unmappedCodeSet = new Set(unmappedItems.map((i) => i.code));

  const footer = (
    <DrawerFooter held={held} isSubmitting={isSubmitting} retryAttempt={retryAttempt} maxRetries={maxRetries} blockedLabel={drawerBlockedLabel({ rowStatus, rejected, providerChanged, gate })}
      reasons={reasons} zeroTotal={zeroTotal} canSubmit={canSubmit} createsCustomer={customer.view.state === "new"} retrying={errorMessage !== null && !held && !rejected}
      gate={gate} onGoTo={goTo} onSubmit={() => onSubmit(values, customerRef)} onClose={discard.requestClose} />
  );
  const helpPanel = pantallaPorId("facturar");
  const helpFooter = <Button variant="secondary" size="lg" block onClick={() => setShowHelp(false)}>Volver al formulario</Button>;

  return (<>
    <Drawer
      open width="xl" focusFirstError busy={isSubmitting} onClose={discard.requestClose} footer={showHelp ? helpFooter : footer}
      title={<>Facturar {documentRefText(detail.id)}<span className="mt-0.5 block text-[13px] font-normal text-muted">{detail.clientName} · {detail.patientName} · {formatDate(detail.createdAt)}</span></>}
      headerActions={
        <button type="button" aria-pressed={showHelp} disabled={isSubmitting} onClick={() => setShowHelp((v) => !v)} className={AYUDA_BOTON_SM_CLASSES}>
          <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="max-sm:hidden">¿Cómo funciona?</span>
          <span className="sm:hidden">Ayuda</span>
        </button>
      }
    >
      {showHelp && helpPanel && (
        <div className="flex flex-col gap-3">
          <button type="button" onClick={() => setShowHelp(false)} className="inline-flex h-8 items-center gap-1 self-start rounded-md text-[13px] font-semibold text-clinical-blue hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Volver al formulario
          </button>
          <AyudaContenido pantalla={helpPanel} />
        </div>
      )}
      <div className={showHelp ? "hidden" : "contents"}>
      <DrawerAlerts
        detail={detail} isSubmitting={isSubmitting} isAdmin={isAdmin} errorMessage={errorMessage} errorDetail={errorDetail} errorSeverity={errorSeverity}
        rejected={rejected} held={held} outcomeUnknown={outcomeUnknown} quickFix={quickFix} onFix={fixField} lock={lock} rowStatus={rowStatus}
        providerChanged={providerChanged} onProviderReviewed={() => f.setReviewedSignature(currentSignature)} gate={gate} isRetryingMode={isRetryingMode} onRetryMode={onRetryMode}
        missingFallback={!pending && detail.items.length === 0 && !fallbackItemCode} unmappedItems={unmappedItems} missingSiigoSettings={!documentTypeId || !sellerId} documentTypeId={documentTypeId} sellerId={sellerId}
        itemsTotal={itemsTotal} netConfirmed={values.netConfirmed} onClose={discard.requestClose} paymentMode={paymentMode}
        // Without the auto-fill, checking the box does nothing visible: «Valor pagado» still defaults to Provet's raw header and `balanced` compares it against the items (C-3(a)). Unchecking never overwrites a retyped value.
        onNetConfirmed={(checked) => f.update({ netConfirmed: checked, ...(checked ? { paidAmount: itemsTotal } : {}) })}
      />
      <div className={isSubmitting || held ? "pointer-events-none flex flex-col gap-3 opacity-55" : "flex flex-col gap-3"} aria-disabled={isSubmitting || held ? true : undefined}>
        <section className={SECTION} aria-labelledby="qe-sec-client">
          <h3 id="qe-sec-client" className={SECTION_TITLE}>Se factura a</h3>
          <DrawerCustomerSection customer={customer} values={values} provet={f.provet} errors={shownErrors} editingDocument={f.editingDocument} customerOpen={f.customerOpen} onCustomerOpen={f.setCustomerOpen} disabled={isSubmitting} onEditDocument={f.setEditingDocument} replace={f.replace} onTouch={f.touch} />
        </section>
        <section className={SECTION} aria-labelledby="qe-sec-pay">
          <h3 id="qe-sec-pay" className={SECTION_TITLE}>Pago</h3>
          <DrawerPaymentLedger mode={paymentMode} paymentMethod={values.paymentMethod} forceSelector={f.provet.paymentMethod === ""} methodOptions={detail.paymentMethodOptions.map((m) => m.provetMethod)} methodError={payError}
            total={itemsTotal} paid={values.paidAmount} balanced={balanced} editingAmount={f.isEditingAmount} disabled={isSubmitting}
            onMethodChange={(paymentMethod) => f.update({ paymentMethod })} onMethodBlur={f.touch("paymentMethod")} onPaidChange={(paidAmount) => f.update({ paidAmount })} onEditAmount={f.setIsEditingAmount} />
        </section>
        <section className={SECTION} aria-labelledby="qe-sec-items">
          <h3 id="qe-sec-items" className={SECTION_TITLE}>Detalle</h3>
          <DrawerItemsFold items={detail.items} open={f.itemsOpen ?? false} unmappedCodes={unmappedCodeSet} onToggle={() => f.setItemsOpen(!f.itemsOpen)} />
          <QuickEditNonBillableNote items={detail.items} />
        </section>
        <DrawerTotal total={itemsTotal} />
      </div>
      </div>
    </Drawer>
    {discard.dialog}
  </>);
}
