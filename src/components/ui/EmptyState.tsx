import type { ReactNode } from "react";

/** Vacío: dice por qué está vacío y qué hacer. Título 15 px, texto 13 px, ícono de 24 px. */
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-10 text-center text-[13px] text-muted">
      {icon && <span className="text-slate-400 [&>svg]:h-6 [&>svg]:w-6" aria-hidden="true">{icon}</span>}
      <p className="text-[15px] font-semibold text-slate-text">{title}</p>
      {children && <div>{children}</div>}
      {action && <div className="mt-1.5">{action}</div>}
    </div>
  );
}
