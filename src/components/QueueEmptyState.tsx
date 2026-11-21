import { CheckCircle2, Info, Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import type { QueueFilter } from "@/mappers/queueFilters";

/** Q-05: vacío tranquilo, con la causa y qué hacer (nunca «Sin consultas pendientes» para «Todas»). */
export function QueueEmpty({ filter, search, counts, refreshSeconds, syncWindowDays, connectionIssue, onClearSearch }: { connectionIssue?: boolean; filter: QueueFilter; search: string; counts: Record<QueueFilter, number>; refreshSeconds?: number; syncWindowDays?: number | null; onClearSearch: () => void }) {
  if (search.trim()) {
    return (
      <EmptyState
        icon={<Search />}
        title={`Sin resultados para «${search.trim()}»`}
        action={<Button variant="secondary" size="sm" onClick={onClearSearch}>Borrar búsqueda</Button>}
      >
        Revise el nombre o el número de consulta, o borre la búsqueda.
      </EmptyState>
    );
  }
  const auto = refreshSeconds ? `La lista se actualiza sola cada ${refreshSeconds} segundos.` : "La lista se actualiza sola.";
  if (connectionIssue) {
    return (
      <EmptyState icon={<Info />} title="No se pudo traer la lista de consultas">
        <span className="flex flex-col gap-1">
          <span>No sabemos si hay consultas por facturar. Revise el aviso de arriba.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "closed") {
    const waiting = counts.pending;
    const outside = counts.outside;
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas por facturar">
        <span className="flex flex-col gap-1">
          <span>
            {outside > 0
              ? `No hay consultas finalizadas después del inicio de la app. ${outside} ${outside === 1 ? "anterior al inicio se factura" : "anteriores al inicio se facturan"} en Siigo Nube.`
              : "Todo lo finalizado en Provet ya está facturado."}
            {waiting > 0 && ` Hay ${waiting} ${waiting === 1 ? "consulta sin finalizar" : "consultas sin finalizar"} en Provet.`}
          </span>
          <span>Si esperaba ver consultas, avise al área que corresponde.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "pending") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas sin finalizar en Provet">
        <span className="flex flex-col gap-1">
          <span>Las ventas abiertas en Provet aparecen aquí hasta que las finalicen.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "zero") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas sin cobro">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las consultas finalizadas en Provet con total $ 0: no se facturan.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "siigo") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas facturadas a mano en Siigo">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las ventas que la app encontró ya facturadas en Siigo Nube: no se emiten otra vez.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "discarded") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas descartadas">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las ventas que el equipo marcó «Ya está en Siigo». Desde el ojo se pueden devolver a la lista.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "unmapped") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas con productos sin mapear">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las consultas cuyos productos de Provet aún no tienen producto en Siigo. Administración los mapea en Ajustes.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  if (filter === "outside") {
    return (
      <EmptyState icon={<CheckCircle2 />} title="No hay consultas anteriores al inicio de la app">
        <span className="flex flex-col gap-1">
          <span>Aquí aparecen las ventas que Provet finalizó antes de la fecha de inicio de la app: se facturan en Siigo Nube.</span>
          <span className="text-xs">{auto}</span>
        </span>
      </EmptyState>
    );
  }
  return (
    <EmptyState icon={<Info />} title="No hay consultas">
      <span className="flex flex-col gap-1">
        <span>Provet no devolvió consultas{syncWindowDays ? ` de los últimos ${syncWindowDays} días` : ""}. Si esperaba ver consultas, avise al área que corresponde.</span>
        <span className="text-xs">{auto}</span>
      </span>
    </EmptyState>
  );
}
