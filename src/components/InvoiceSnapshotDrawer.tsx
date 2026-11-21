"use client";

import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Drawer } from "@/components/ui/Drawer";
import { StaffName } from "@/components/StaffBadge";
import { formatCOP } from "@/mappers/consultationQueue";
import { documentNumberLabel } from "@/mappers/documentNumberView";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";
import { documentKindLabel, formatHistoryDate } from "./InvoiceHistory";

interface InvoiceSnapshotDrawerProps {
  row: InvoiceHistoryRow | null;
  onClose: () => void;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <dl className="grid grid-cols-1 gap-x-3 sm:grid-cols-[130px_1fr] gap-y-1.5 text-sm">{children}</dl>
    </section>
  );
}
const Dt = ({ children }: { children: ReactNode }) => <dt className="text-xs text-muted">{children}</dt>;
const Dd = ({ children, strong }: { children: ReactNode; strong?: boolean }) => (
  <dd className={`min-w-0 break-words text-slate-text ${strong ? "font-semibold" : ""}`}>{children}</dd>
);

/** «10:12» en hora de Colombia. */
function timeOf(value: Date): string {
  return new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date(value));
}

/** H-06: «lo que se envió» — solo lectura. Esc cierra (Drawer). */
export function InvoiceSnapshotDrawer({ row, onClose }: InvoiceSnapshotDrawerProps) {
  const s = row?.formSnapshot;
  const title = row ? (
    <>
      {documentKindLabel(row.documentKind)} {row.invoiceNumber ?? row.invoiceId} · lo que se envió
      <span className="mt-0.5 block text-[13px] font-normal text-muted">
        {row.consultationId && <>Provet {documentNumberLabel(row.consultationId)} · </>}Emitida el {formatHistoryDate(row.emittedAt)} a las {timeOf(row.emittedAt)}{row.emittedByName && <> por <span className="align-middle"><StaffName name={row.emittedByName} size="sm" /></span></>}
      </span>
    </>
  ) : null;

  return (
    <Drawer open={row !== null} title={title} onClose={onClose}>
      {row && (
        <>
          {!s ? (
            <Alert tone="info" icon={<Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Sin el detalle del formulario">
              Esta factura fue emitida antes de que la app empezara a guardar el detalle exacto del formulario. Solo se conserva lo mostrado en la tabla del historial.
            </Alert>
          ) : (
            <>
              <Alert tone="info" icon={<Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Solo lectura">
                Estos datos ya están en la DIAN y no se pueden cambiar. Si hay un error, genere una nota crédito y vuelva a facturar.
              </Alert>
              <Section title="Cliente">
                <Dt>Nombre</Dt><Dd>{s.name}</Dd>
                <Dt>Documento</Dt><Dd>{s.identificationType} {s.identificationNumber}</Dd>
                <Dt>Correo</Dt><Dd>{s.email}</Dd>
                <Dt>Teléfono</Dt><Dd>{s.phone}</Dd>
              </Section>
              <Section title="Pago">
                <Dt>Forma de pago</Dt><Dd>{s.paymentMethod}</Dd>
                {/* La nota crédito parcial copia el formulario de la factura original: su valor pagado no es el de la nota. */}
                {row.documentKind !== "partial_credit_note" && <><Dt>Valor pagado</Dt><Dd strong>{formatCOP(s.paidAmount)}</Dd></>}
              </Section>
            </>
          )}
          <Section title="DIAN">
            <Dt>CUFE</Dt>
            <Dd>
              {row.cufe ? (
                <>
                  <span className="break-all">{row.cufe}</span> <span className="text-xs text-muted">(código único de la DIAN)</span>
                </>
              ) : (
                <span className="text-muted">Todavía no lo asigna la DIAN</span>
              )}
            </Dd>
          </Section>
        </>
      )}
    </Drawer>
  );
}
