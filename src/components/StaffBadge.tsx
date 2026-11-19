import { STAFF_TONES, staffBadge } from "@/mappers/staffBadge";

/**
 * Chapa de iniciales + nombre (EM2). El nombre va SIEMPRE al lado: el color nunca es el único dato.
 * `prefix` («Emitió:») va antes del nombre. Sin nombre ⇒ «—». `sm` (20 px) para las notas de pantallas chicas.
 */
export function StaffName({ name, size = "md", prefix }: { name: string | null | undefined; size?: "md" | "sm"; prefix?: string }) {
  const badge = staffBadge(name);
  if (!name || !name.trim()) return <span className="text-muted">—</span>;
  const tone = badge ? STAFF_TONES[badge.tone]! : null;
  const dim = size === "sm" ? "h-5 w-5 text-[10px]" : "h-6 w-6 text-[11px]";
  return (
    <span className="inline-flex items-center gap-2">
      {badge && tone && (
        <span
          data-staff-chip
          aria-hidden="true"
          style={{ backgroundColor: tone.bg, color: tone.text, borderColor: tone.border }}
          className={`inline-flex ${dim} shrink-0 items-center justify-center rounded-md border font-bold tracking-wide`}
        >
          {badge.initials}
        </span>
      )}
      <span>{prefix ? `${prefix} ${name}` : name}</span>
    </span>
  );
}
