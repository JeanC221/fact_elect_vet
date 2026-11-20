import { AlertTriangle, Clock, Receipt, Store } from "lucide-react";
import { externalMarkView } from "@/mappers/externalMatchView";
import { QueueStateBadge } from "./QueueStateBadge";
import { Badge } from "@/components/ui/Badge";
import { formatCOP, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import { documentNumberLabel } from "@/mappers/documentNumberView";

/** V1.6 (M-3): una venta de mostrador no tiene consulta (`consultationId` null, D-2); una fila en caché sin el campo es una consulta. */
export function queueRowKind(row: Pick<ConsultationQueueRow, "consultationId">): "Consulta" | "Venta de mostrador" {
  return row.consultationId === null ? "Venta de mostrador" : "Consulta";
}

/** Primera columna de la cola: el número de Provet y debajo el tipo («Consulta» / «Venta de mostrador»). */
export function QueueDocLabel({ row }: { row: ConsultationQueueRow }) {
  const sale = queueRowKind(row) === "Venta de mostrador";
  return (
    <>
      {documentNumberLabel(row.id)}
      <div className="flex items-center gap-1 text-xs font-normal text-muted">
        {sale && <Store className="h-3 w-3 shrink-0" aria-hidden="true" />}
        {queueRowKind(row)}
      </div>
    </>
  );
}

/** Total y sus avisos (C-3, C-11, C-16, C-18): una sola fuente para la tabla y las tarjetas del celular. */
export function QueueTotalContent({ row, align = "end" }: { row: ConsultationQueueRow; align?: "end" | "start" }) {
  const note = align === "end" ? "mt-0.5 flex items-center justify-end gap-0.5" : "mt-0.5 flex items-center gap-0.5";
  return (
    <>
        {/* C-3(c): must go through formatCOP like every other
            rendering of this same amount (the drawer's "Monto
            pagado", the mismatch/reversal badges below). Printing
            the raw float here made 33.5 read as "33.5" in this
            column and "$34" in the drawer for the identical
            consultation. */}
        {formatCOP(row.total)}
        {/* C-11: the disagreement is shown where the number is, not
            as a separate badge, so the two amounts sit side by side. */}
        {row.totalMismatch && row.provetStatus !== "pending" && (
          <div
            className={`${note} text-xs font-medium text-status-rejected-text`}
            title={`La factura de Provet dice ${formatCOP(row.totalMismatch.expectedTotal)} y sus líneas suman ${formatCOP(row.totalMismatch.itemsTotal)}.`}
          >
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            Líneas: {formatCOP(row.totalMismatch.itemsTotal)}
          </div>
        )}
        {/* C-16: NOT a mismatch — factura y nota crédito se cancelan a
            la fecha. Distinto de totalMismatch a propósito: aquí los
            dos importes de Provet son correctos, no hay nada que revisar. */}
        {row.fullyReversed && (
          <div
            className={`${note} text-xs font-medium text-status-draft-text`}
            title="Esta consulta fue facturada y luego revertida por completo con una nota crédito por el mismo importe. No hay nada que emitir."
          >
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            Revertida (nota crédito)
          </div>
        )}
        {/* C-18: not a mismatch either — items/total agree exactly
            (items are the ordinaria's rows alone), but Provet
            already refunded part of this consultation, so it
            still needs review before the ordinaria can be
            emitted at its gross amount. */}
        {row.hasCreditNote && !row.totalMismatch && !row.fullyReversed && (
          <div
            className={`${note} text-xs font-medium text-status-rejected-text`}
            title="Esta consulta tiene una nota crédito real de Provet asociada. Revísela antes de emitir la factura ordinaria."
          >
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            Nota crédito asociada
          </div>
        )}
    </>
  );
}

/** Estado de la fila: «Sin finalizar en Provet» o el estado de facturación del servidor. Una sola fuente para la tabla y las tarjetas. */
export function QueueStatusContent({ row, isAdmin, unmappedCount, pairNote }: { row: ConsultationQueueRow; isAdmin: boolean; unmappedCount?: number; pairNote?: string }) {
  // Q-04: una venta abierta en Provet no se factura; la fila lo dice (antes solo el title del botón).
  const openInProvet = row.provetStatus === "pending" && (!row.queueState || row.queueState.state === "PENDIENTE");
  // F.7: the Siigo verdict replaces «Por facturar» (never a state that says more).
  const mark = openInProvet ? null : externalMarkView(row, pairNote);
  return (
    <>
        {mark ? (
          <div className="flex flex-col items-start gap-1">
            <Badge tone={mark.tone} icon={mark.kind === "one" ? <Receipt className="h-3 w-3" aria-hidden="true" /> : <AlertTriangle className="h-3 w-3" aria-hidden="true" />}>{mark.label}</Badge>
            <span className="text-xs text-muted">{mark.note}</span>
          </div>
        ) : openInProvet ? (
          <div className="flex flex-col items-start gap-1">
            <Badge tone="warn" icon={<Clock className="h-3 w-3" aria-hidden="true" />}>Sin finalizar en Provet</Badge>
            <span className="text-xs text-muted">Finalícela en Provet para facturar</span>
          </div>
        ) : (
          <div className="flex flex-wrap items-start gap-x-1.5 gap-y-1">
            <QueueStateBadge queueState={row.queueState} isAdmin={isAdmin} />
            {unmappedCount !== undefined && (
              <Badge tone="warn" icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />} title={`${unmappedCount === 1 ? "1 ítem no tiene" : `${unmappedCount} ítems no tienen`} producto en Siigo. Avise a administración para mapearlo antes de facturar.`}>Falta mapear</Badge>
            )}
            {row.provetStatus === "pending" && (
              <span className="inline-flex items-center gap-0.5 text-xs text-muted">
                <Clock className="h-3 w-3" aria-hidden="true" />
                Sin finalizar en Provet
              </span>
            )}
          </div>
        )}
    </>
  );
}
