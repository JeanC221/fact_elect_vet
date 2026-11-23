import { useEffect } from "react";
import { shouldConfirmLeave, unsavedLeaveText } from "@/mappers/uxMovil";

/** El clic que el guardia mira; `true` = lo frenó (la persona eligió quedarse). */
export function guardClick(e: MouseEvent, currentUrl: string, changes: number, confirmFn: (text: string) => boolean): boolean {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null | undefined;
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return false;
  if (!shouldConfirmLeave(true, currentUrl, a.href) || confirmFn(unsavedLeaveText(changes))) return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}

/**
 * CA-02 — con cambios sin guardar, recargar o cerrar la pestaña usa el aviso del navegador y un enlace interno
 * (menú, barra) pregunta antes de salir. No cambia qué se guarda ni cuándo: solo evita perderlo sin aviso.
 */
export function useUnsavedChangesGuard(dirty: boolean, changes: number): void {
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const onClick = (e: MouseEvent) => { guardClick(e, window.location.href, changes, (t) => window.confirm(t)); };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => { window.removeEventListener("beforeunload", onBeforeUnload); document.removeEventListener("click", onClick, true); };
  }, [dirty, changes]);
}
