"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { formatCOP, type QuickEditDetail } from "@/mappers/consultationQueue";
import type { UnmappedItem } from "@/mappers/provetToSiigo";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";
import { partialCreditNoteAlertText } from "@/mappers/partialCreditNoteAlert";
import { groupUnmapped, unmappedGroupsDetail, unmappedGroupsText } from "@/mappers/unmappedSummary";
import { Alert } from "./ui/Alert";

const money = (value: number): string => formatCOP(value).replace("$", "$ ");
const WARN_ICON = <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />;

export interface DrawerDataAlertsProps {
  detail: QuickEditDetail;
  isSubmitting: boolean;
  isAdmin: boolean;
  missingFallback: boolean;
  unmappedItems: readonly UnmappedItem[];
  missingSiigoSettings: boolean;
  documentTypeId?: number;
  sellerId?: number;
  itemsTotal: number;
  netConfirmed: boolean;
  onNetConfirmed: (checked: boolean) => void;
  /** Ajustes → forma de pago de la factura: decide quién emite la nota crédito parcial (texto del aviso). */
  paymentMode?: InvoicePaymentMode;
}

/** CF6: configuration and Provet-data notices (unmapped items, Siigo settings, totals, credit notes). Presentation only. */
export function DrawerDataAlerts(p: DrawerDataAlertsProps) {
  const { detail, isSubmitting, isAdmin, unmappedItems, documentTypeId, sellerId, itemsTotal } = p;
  // C-11: Provet's header total and its own rows disagree. Not fixable from Ajustes (the source data is wrong): styled as a rejection.
  const totalMismatch = detail.provetPending ? null : detail.totalMismatch ?? null;
  // C-16: NOT a disagreement: invoice and credit note cancel to the cent. Separate flag from totalMismatch: different messages.
  const fullyReversed = detail.fullyReversed ?? false;
  // C-18: independent of totalMismatch: with a real credit note items/total AGREE (the ordinaria's rows alone), so totalMismatch is null
  // and the review checkbox must gate on this flag too, or the button would submit with no review exactly where one is most needed.
  const hasCreditNote = detail.hasCreditNote ?? false;
  // CP3: one line, grouped by name («Medicamento Recetado ×14»): 20 lines are never listed twice.
  const groups = groupUnmapped(unmappedItems);
  const unmappedTitle = unmappedItems.length === 1 ? `«${unmappedItems[0].name}» no tiene producto en Siigo` : `${unmappedItems.length} ítems no tienen producto en Siigo: ${unmappedGroupsText(groups)}`;
  const unmappedCodes = unmappedGroupsDetail(groups);
  const catalogLink = <Link href="/settings/mapping" className="font-semibold underline">Ajustes → Mapeo de Catálogo</Link>;

  return (
    <>
      {p.missingFallback && (
        <div id="qe-fallback" tabIndex={-1}>
          <Alert tone="warn" icon={WARN_ICON} title="Esta consulta no tiene ítems registrados en Provet." />
        </div>
      )}
      {/* 10.10. Same check as the mapper's UnmappedItemError, shown before submit. E-04: reception cannot open the catalog, so it is told to ask. */}
      {unmappedItems.length > 0 && (
        <div data-testid="unmapped-items" id="qe-unmapped" tabIndex={-1}>
          <Alert tone="err" icon={WARN_ICON} title={unmappedTitle} detail={unmappedCodes} detailLabel="Detalle para administración">
            {isAdmin
              ? <>Mapee cada ítem y sincronice el catálogo en {catalogLink} antes de emitir.</>
              : "Sin eso la factura saldría sin IVA o con un código desconocido. Avise al área que corresponde para que lo configure; después vuelva a abrir esta consulta."}
          </Alert>
        </div>
      )}
      {p.missingSiigoSettings && (
        <div id="qe-settings" tabIndex={-1}>
        <Alert tone="warn" icon={WARN_ICON} title={isAdmin ? "Falta configurar Siigo" : "Falta una configuración de Siigo"}>
          {isAdmin
            ? <>Falta configurar {!documentTypeId && !sellerId ? "el tipo de documento y el vendedor" : !documentTypeId ? "el tipo de documento" : "el vendedor"} de Siigo en {catalogLink} antes de poder emitir.</>
            : "Avise al área que corresponde; usted no puede arreglarlo desde aquí."}
        </Alert>
        </div>
      )}
      {totalMismatch && (
        <Alert tone="err" icon={WARN_ICON} title="Los totales de Provet no cuadran">
          <div className="my-1.5 flex gap-6">
            <div><div className="text-xs">La factura de Provet dice</div><div className="text-base font-bold">{money(totalMismatch.expectedTotal)}</div></div>
            <div><div className="text-xs">Las líneas suman</div><div className="text-base font-bold">{money(totalMismatch.itemsTotal)}</div></div>
          </div>
          Si es una devolución que ya está en la consulta, confirme abajo el valor de las líneas. Si no, corrija la consulta en Provet antes de emitir.
        </Alert>
      )}
      {/* C-18. Own message, independent of totalMismatch: for a real partial credit note items/total AGREE, so totalMismatch is null. */}
      {hasCreditNote && !totalMismatch && !fullyReversed && (
        <Alert tone="err" icon={WARN_ICON} title="Esta consulta tiene una nota crédito parcial en Provet">
          {partialCreditNoteAlertText(p.paymentMode)}
        </Alert>
      )}
      {/* C-15/C-18. Human confirmation only; the server re-verifies a real credit note backs it (hasRealCreditNote). */}
      {(totalMismatch || hasCreditNote) && !fullyReversed && (
        <label className="flex items-start gap-2 rounded-md border border-grid-line bg-cool-grey px-3 py-2.5 text-[13px] text-slate-text">
          <input type="checkbox" id="qe-netConfirmed" checked={p.netConfirmed} onChange={(e) => p.onNetConfirmed(e.target.checked)} disabled={isSubmitting} className="mt-0.5 shrink-0" />
          <span>Revisé las líneas: el valor a facturar es <b>{money(itemsTotal)}</b></span>
        </label>
      )}
      {/* C-16: own message — there is no mismatch to review. */}
      {fullyReversed && (
        <Alert tone="warn" icon={WARN_ICON} title="No hay factura que emitir">
          Esta consulta fue facturada por {formatCOP(detail.total)} y luego revertida por completo con una nota crédito por el mismo importe. No hay factura que emitir: ambos importes de Provet son correctos y suman cero.
        </Alert>
      )}
    </>
  );
}
