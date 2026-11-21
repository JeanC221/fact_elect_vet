import { SearchX } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

/** Con Estado o Tipo marcados y ninguna fila: lo dice (no «No hay consultas por facturar») y ofrece quitarlos. */
export function QueueFacetEmpty({ onClear }: { onClear: () => void }) {
  return (
    <EmptyState icon={<SearchX />} title="Ninguna consulta con esos filtros" action={<Button variant="secondary" size="sm" onClick={onClear}>Quitar filtros</Button>}>
      Cambie de vista o quite los filtros de Estado y Tipo para ver más.
    </EmptyState>
  );
}
