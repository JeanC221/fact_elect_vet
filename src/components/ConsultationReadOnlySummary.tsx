"use client";

import type { ReactNode } from "react";
import { Monitor } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { formatCOP, type ConsultationQueueRow } from "@/mappers/consultationQueue";
import { documentNumberLabel } from "@/mappers/documentNumberView";
import { isDismissedRow } from "@/mappers/queueDismissClient";
import { RestoreAction } from "./QueueDismissAction";
import { QueueStatusContent, QueueTotalContent, queueRowKind } from "./QueueCells";

/** «18/10 · 10:12» en hora de Colombia (UTC-5). */
function formatSummaryDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).formatToParts(new Date(value));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")} · ${get("hour")}:${get("minute")}`;
}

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
          <p className="text-[13px] text-muted">{formatSummaryDate(row.createdAt)}{` · ${queueRowKind(row)}`}{row.patientName && row.patientName !== "—" ? ` · ${row.patientName}` : ""}</p>
          <Section title="Estado">
            <QueueStatusContent row={row} isAdmin={isAdmin} />
          </Section>
          <Section title="Cliente">
            <dl className="flex flex-col gap-2">
              <Field label="Nombre">{row.clientName}</Field>
              <Field label="Documento">{row.clientDoc}</Field>
              {row.email && <Field label="Correo">{row.email}</Field>}
            </dl>
          </Section>
          <Section title="Pago">
            <dl className="flex flex-col gap-2">
              <Field label="Forma de pago">{row.paymentMethod || "—"}</Field>
              <Field label="Total"><QueueTotalContent row={row} align="start" /></Field>
            </dl>
          </Section>
          {row.items.length > 0 && (
            <Section title="Lo que se factura">
              <table className="w-full border-collapse text-[13px]">
                <tbody>
                  {row.items.map((it, i) => (
                    <tr key={`${it.code}-${i}`} className="border-b border-grid-line align-top">
                      <td className="py-1.5 pr-2 text-slate-text">{it.name}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums text-muted">{it.quantity}</td>
                      <td className="py-1.5 text-right tabular-nums text-slate-text">{formatCOP(it.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>
          )}
        </>
      )}
    </Drawer>
  );
}
