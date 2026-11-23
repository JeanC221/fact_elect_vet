import { useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { useDialogBehavior } from "./useDialogBehavior";

export type DrawerWidth = "md" | "wide" | "xl";

const WIDTH: Record<DrawerWidth, string> = { md: "w-full sm:w-[480px]", wide: "w-full sm:w-[560px]", xl: "w-full sm:w-[640px]" };

/** Clases del panel: 480 px (560 «wide», 640 «xl» = cajón de facturar, medido en CP6) desde 640 px, pantalla completa por debajo; alto completo, cuerpo y pie en columna. */
export function drawerClasses(width: DrawerWidth = "md"): string {
  return `relative flex h-full max-w-full flex-col sm:border-l sm:border-grid-line bg-pure-white shadow-[-8px_0_24px_rgba(26,32,44,0.12)] ${WIDTH[width]}`;
}

const FIRST_ERROR_THEN_TITLE = ["[aria-invalid=\"true\"]", "h2[tabindex=\"-1\"]"] as const;

interface DrawerProps {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  /** Contenido que se desplaza. */
  children?: ReactNode;
  /** Pie fijo (acción principal): no se desplaza con el cuerpo. */
  footer?: ReactNode;
  width?: DrawerWidth;
  /** Mientras es `true` no se cierra con Esc, clic fuera ni la X. */
  busy?: boolean;
  closeLabel?: string;
  /** Capa sobre el cuerpo (p. ej. «Emitiendo…»). */
  overlay?: ReactNode;
  /** Botones junto a la X (p. ej. «¿Cómo funciona?»). */
  headerActions?: ReactNode;
  /** UX6 · F-01: al abrir, el foco va al primer campo con error y, si no hay, al título (no al botón de ayuda). */
  focusFirstError?: boolean;
}

/** Panel lateral: encabezado fijo · cuerpo con scroll · pie fijo. Esc cierra; el foco queda dentro y se devuelve al cerrar. */
export function Drawer({ open, title, onClose, children, footer, width = "md", busy = false, closeLabel = "Cerrar", overlay, headerActions, focusFirstError = false }: DrawerProps) {
  const titleId = useId();
  const ref = useDialogBehavior<HTMLElement>({ open, busy, onClose, initialFocusSelectors: focusFirstError ? FIRST_ERROR_THEN_TITLE : undefined });
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <aside ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={drawerClasses(width)}>
        {overlay}
        <header className="flex flex-none items-start gap-2 border-b border-grid-line px-4 py-3">
          <h2 id={titleId} tabIndex={focusFirstError ? -1 : undefined} className="min-w-0 flex-1 text-base font-semibold text-slate-text">{title}</h2>
          {headerActions}
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={closeLabel}
            className="rounded-md p-1 text-muted hover:bg-cool-grey disabled:opacity-40"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <div className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3">{children}</div>
        {footer && <footer className="flex flex-none flex-col gap-2 border-t border-grid-line bg-pure-white px-4 py-3">{footer}</footer>}
      </aside>
    </div>
  );
}
