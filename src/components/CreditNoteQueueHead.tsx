import { TH_CLASS, THEAD_CLASS, THEAD_ROW_CLASS } from "./tableHeadStyle";

/** T16 (R-07): bajo 1024 px «Consulta», «Cliente · paciente» y «Pago» dejan de ser columnas («Pago» ya lo dice la insignia de «Estado»). */
export const CN_LG_ONLY = "hidden lg:table-cell";

export function CreditNoteQueueHead() {
  return (
    <thead className={THEAD_CLASS}>
      <tr className={THEAD_ROW_CLASS}>
        <th className={TH_CLASS}>Devolución en Provet</th>
        <th className={`${TH_CLASS} ${CN_LG_ONLY}`}>Factura original</th>
        <th className={`${TH_CLASS} ${CN_LG_ONLY}`}>Cliente · paciente</th>
        <th className={`${TH_CLASS} text-right`}>Valor</th>
        <th className={TH_CLASS}>Plazo</th>
        <th className={`${TH_CLASS} ${CN_LG_ONLY}`}>Pago</th>
        <th className={TH_CLASS}>Estado</th>
        <th className={TH_CLASS}><span className="sr-only">Acción</span></th>
      </tr>
    </thead>
  );
}
