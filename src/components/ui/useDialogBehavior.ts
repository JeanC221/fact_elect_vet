import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Índice al que va el foco con Tab / Shift+Tab dentro de un contenedor (da la vuelta en los extremos). */
export function nextFocusIndex(current: number, total: number, backwards: boolean): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return backwards ? total - 1 : 0;
  return backwards ? (current - 1 + total) % total : (current + 1) % total;
}

/** UX6 · F-01: el primer elemento que case con alguno de los selectores, en ese orden (p. ej. el primer campo con error y, si no hay, el título). */
export function findInitialFocus(root: ParentNode, selectors: readonly string[] | undefined): HTMLElement | null {
  for (const s of selectors ?? []) {
    const el = root.querySelector<HTMLElement>(s);
    if (el) return el;
  }
  return null;
}

interface Options {
  open: boolean;
  /** Mientras es `true` Esc no cierra (p. ej. se está enviando). */
  busy?: boolean;
  onClose: () => void;
  /** Elemento que recibe el foco al abrir; por defecto el primero enfocable del contenedor. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** Alternativa a `initialFocus` sin ref: selectores probados en orden dentro del contenedor. */
  initialFocusSelectors?: readonly string[];
}

/** UX2: diálogos abiertos, el último arriba. Solo el de arriba atiende Esc y Tab (una confirmación sobre un cajón). */
const openStack: object[] = [];

/**
 * Comportamiento común de Drawer y ConfirmDialog: Esc cierra, el foco queda atrapado dentro y se
 * devuelve al elemento que lo tenía al abrir.
 */
export function useDialogBehavior<T extends HTMLElement>({ open, busy = false, onClose, initialFocus, initialFocusSelectors }: Options): RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const latest = useRef({ busy, onClose });
  latest.current = { busy, onClose };

  useEffect(() => {
    if (!open) return;
    const root = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const token = {};
    openStack.push(token);
    const focusables = () => (root ? Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)) : []);

    (initialFocus?.current ?? (root && findInitialFocus(root, initialFocusSelectors)) ?? focusables()[0] ?? root)?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== token) return;
      if (e.key === "Escape") {
        if (!latest.current.busy) {
          e.stopPropagation();
          latest.current.onClose();
        }
        return;
      }
      if (e.key !== "Tab" || !root) return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const current = items.indexOf(document.activeElement as HTMLElement);
      const inside = root.contains(document.activeElement);
      const next = nextFocusIndex(inside ? current : -1, items.length, e.shiftKey);
      // Solo se intercepta en los extremos o si el foco salió del contenedor; el resto lo hace el navegador.
      if (!inside || (e.shiftKey && current <= 0) || (!e.shiftKey && current === items.length - 1)) {
        e.preventDefault();
        items[next]?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      // A dialog opened on top meanwhile keeps the focus (a reset's temporary password over its confirmation).
      const wasTop = openStack[openStack.length - 1] === token;
      openStack.splice(openStack.indexOf(token), 1);
      if (wasTop && previous?.isConnected) previous.focus();
    };
    // `initialFocus` es un ref estable; solo reaccionamos a abrir/cerrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return ref;
}
