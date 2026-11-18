import { User } from "lucide-react";
import type { SessionLabel } from "@/mappers/sessionLabel";

/** «Ana Pérez · Recepción»: con qué cuenta está abierta esta pantalla (varios puestos comparten el equipo). */
export function SessionUserBadge({ label, className = "" }: { label: SessionLabel | null; className?: string }) {
  if (!label) return null;
  const full = label.role ? `${label.name}, ${label.role}` : label.name;
  return (
    <span aria-label={`Sesión de ${full}`} title={full} className={`inline-flex min-w-0 items-center gap-1.5 text-[13px] text-slate-text ${className}`}>
      <User className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <span className="truncate font-semibold">{label.name}</span>
      {label.role && <span className="shrink-0 text-muted">· {label.role}</span>}
    </span>
  );
}
