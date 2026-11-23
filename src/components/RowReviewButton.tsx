import { Button } from "@/components/ui/Button";

/** UX6 · C-14 — «Facturar» / «Revisar y facturar» de la fila. Si está deshabilitado, el motivo se ve bajo el botón (en tableta y con lector no hay `title`). */
export function RowReviewButton({ off, why, label, variant, onClick }: {
  off: boolean; why?: string; label: string; variant: "primary" | "secondary"; onClick: () => void;
}) {
  const button = <Button variant={variant} size="sm" className="max-lg:h-9" onClick={onClick} disabled={off} title={why}>{label}</Button>;
  if (!off || !why) return button;
  return (
    <span className="inline-flex flex-col items-end gap-1">
      {button}
      <span className="max-w-[16rem] text-right text-xs text-muted">{why}</span>
    </span>
  );
}
