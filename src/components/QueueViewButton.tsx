import { Eye } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { documentRefText } from "@/mappers/documentNumberView";

/** The eye of a queue row: opens the read-only detail of the consultation (what Provet has: client, payment, lines). It never emits. */
export function QueueViewButton({ id, onView }: { id: string; onView: (id: string) => void }) {
  return (
    <Button variant="icon" size="sm" aria-label={`Ver ${documentRefText(id)}`} title="Ver el detalle de la consulta" onClick={() => onView(id)}>
      <Eye className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}
