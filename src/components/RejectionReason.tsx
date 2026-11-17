import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";

/** H-05: por qué la DIAN rechazó el documento. Una sola fuente para la tabla y las tarjetas. */
export function RejectionReason({ r, checkedAgo }: { r: InvoiceHistoryRow; checkedAgo: string | null }) {
  return (
    <div className="rounded-md border border-status-rejected-border bg-status-rejected-bg px-3 py-2.5 text-status-rejected-text">
      <div className="font-semibold">Por qué la rechazó</div>
      <div className="mt-1.5 rounded-md border border-grid-line bg-pure-white px-3 py-2 text-slate-text">
        <div className="text-xs font-semibold text-muted">Mensaje de la DIAN (textual)</div>
        <p className="mt-0.5 whitespace-pre-wrap break-words font-mono text-[13px]">{r.dianErrors}</p>
      </div>
      <p className="mt-2">
        <b>Qué hacer:</b> corrija los datos y reenvíela desde Siigo Nube. Aquí no se emite de nuevo.
        {checkedAgo && ` Última consulta a la DIAN: ${checkedAgo}.`}
      </p>
    </div>
  );
}
