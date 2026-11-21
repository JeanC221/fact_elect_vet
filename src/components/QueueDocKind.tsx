import { Stethoscope, Store } from "lucide-react";

const BASE = "mt-0.5 inline-flex min-h-[20px] items-center gap-1 rounded-md border px-2 text-xs leading-4 font-semibold";
const CONSULTA = "border-info-border bg-info-bg text-clinical-blue";
const VENTA = "border-sale-border bg-sale-bg text-sale-text";

/** Tipo del documento en la cola (mockup 25-A): chip de color + icono + texto, nunca solo color. */
export function QueueDocKind({ sale }: { sale: boolean }) {
  const Icon = sale ? Store : Stethoscope;
  return (
    <span className={`${BASE} ${sale ? VENTA : CONSULTA}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {sale ? "Venta de mostrador" : "Consulta"}
    </span>
  );
}
