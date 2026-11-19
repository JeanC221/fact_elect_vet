import { ArrowRight } from "lucide-react";

function Tile({ name, note, from, test }: { name: string; note: string; from: boolean; test: boolean }) {
  const tone = test ? "border-mode-test bg-mode-test-soft text-mode-test-ink" : "border-status-accepted-text bg-status-accepted-bg text-status-accepted-text";
  return (
    <div className={`flex flex-1 flex-col rounded-md border px-3 py-2 ${from ? "border-dashed" : ""} ${tone}`}>
      <b className="text-sm">{name}</b>
      <span className="text-xs">{note}</span>
    </div>
  );
}

/** Origen (tenue, borde punteado) → destino (pleno) del cambio de modo (MD3, A-04). */
export function ModeChangeSummary({ toProduction }: { toProduction: boolean }) {
  const pruebas = { name: "Pruebas", note: "Sin DIAN", test: true };
  const produccion = { name: "Producción", note: "Con validez legal", test: false };
  const [from, to] = toProduction ? [pruebas, produccion] : [produccion, pruebas];
  return (
    <div className="flex items-center gap-2">
      <Tile {...from} from />
      <ArrowRight className="h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
      <Tile {...to} from={false} />
    </div>
  );
}
