"use client";

import type { ReactNode } from "react";
import { Monitor } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { formatCOP, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import { documentNumberLabel } from "@/mappers/documentNumberView";
import { isDismissedRow } from "@/mappers/queueDismissClient";
import { RestoreAction } from "./QueueDismissAction";
import { queueReasonView, formatReasonDate } from "@/mappers/queueReasonView";
import { QueueReasonSection } from "./QueueReasonSection";
import { QueueStatusContent, QueueTotalContent, queueRowKind } from "./QueueCells";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="break-words text-[13px] text-slate-text">{children}</dd>
    </div>
  );
}

/**
 * T16 R-04 — estado de una consulta, solo lectura, para el celular. Solo presentación sobre la fila que la cola ya tiene:
 * sin peticiones, sin bloqueo de edición y sin campos editables ni botón de emitir (esos viven en `QuickEditDrawer`,
 * que en el celular no se monta). El estado y los avisos del total salen de las mismas piezas que la tabla.
 */
/** `mobile`: the phone cannot bill, so the footer says where to (the desktop view has the real buttons beside the eye). */
export function ConsultationReadOnlySummary({ row, isAdmin, mobile = false, onClose }: { row: ConsultationQueueRow | null; isAdmin: boolean; mobile?: boolean; onClose: () => void }) {
  const reason = row ? queueReasonView(row) : null;
  return (
    <Drawer
      open={row !== null}
      title={row ? documentNumberLabel(row.id) : ""}
      onClose={onClose}
      closeLabel="Volver a la cola"
      footer={(mobile || (row && isDismissedRow(row))) ? (
        <div className="flex flex-col gap-2">
          {row && isDismissedRow(row) && <RestoreAction id={row.id} onDone={onClose} />}
          {mobile && (
            <p role="note" className="flex items-start gap-2 rounded-md border border-info-border bg-info-bg px-3 py-2 text-[13px] text-info-text">
              <Monitor className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              Para facturar, abra esta consulta en un computador o una tablet.
            </p>
          )}
        </div>
      ) : undefined}
    >
      {row && (
        <>
          <p className="text-[13px] text-muted">{formatReasonDate(row.createdAt)}{` · ${queueRowKind(row)}`}{row.patientName && row.patientName !== "—" ? ` · ${row.patientName}` : ""}</p>
          {/* V5.2b: a row outside «Listas» says why (and its dates) here; a row of «Listas» (phone) keeps «Estado». */}
          {reason ? <QueueReasonSection view={reason} /> : (
            <Section title="Estado">
              <QueueStatusContent row={row} isAdmin={isAdmin} />
            </Section>
          )}
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs text-muted">Total</span>
            <span className="text-xl font-bold tabular-nums text-slate-text"><QueueTotalContent row={row} align="end" /></span>
          </div>
          <Section title="Cliente y pago">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <div className="col-span-2"><Field label="Cliente">{row.clientName}</Field></div>
              <Field label="Documento">{row.clientDoc}</Field>
              <Field label="Forma de pago">{row.paymentMethod || "—"}</Field>
              {row.email && <div className="col-span-2"><Field label="Correo">{row.email}</Field></div>}
              <Field label="Creada">{formatReasonDate(row.createdAt)}</Field>
              <Field label="Finalizada">{reason?.finalizedLabel ?? (row.finalizedAt ? formatReasonDate(row.finalizedAt) : "—")}</Field>
            </dl>
          </Section>
          {row.items.length > 0 && (
            <Section title={`Líneas (${row.items.length})`}>
              <table className="w-full border-collapse text-[13px] tabular-nums">
                <thead>
                  <tr className="border-b border-grid-line text-xs text-muted">
                    <th scope="col" className="py-1 text-left font-semibold">Ítem</th>
                    <th scope="col" className="py-1 text-right font-semibold">Cant.</th>
                    <th scope="col" className="py-1 pl-2 text-right font-semibold">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {row.items.map((it, i) => (
                    <tr key={`${it.code}-${i}`} className="border-b border-grid-line align-top">
                      <td className="py-1.5 pr-2 text-slate-text">{it.name}</td>
                      <td className="py-1.5 pr-2 text-right text-muted">{it.quantity}</td>
                      <td className="py-1.5 text-right text-slate-text">{formatCOP(it.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={2} className="pt-2 font-semibold text-slate-text">Total</td><td className="pt-2 text-right font-semibold text-slate-text">{formatCOP(row.total)}</td></tr>
                </tfoot>
              </table>
            </Section>
          )}
        </>
      )}
    </Drawer>
  );
}
