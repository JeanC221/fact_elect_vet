import { useSyncExternalStore } from "react";

/** T16 Q3: modo consulta si el ancho es < 640 px (celular) o el alto < 500 px (celular horizontal). Misma regla que `sm` de Tailwind. */
export const READ_ONLY_VIEWPORT_QUERY = "(max-width: 639px), (max-height: 499px)";

function subscribe(onChange: () => void): () => void {
  const mql = window.matchMedia(READ_ONLY_VIEWPORT_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

const getSnapshot = (): boolean => window.matchMedia(READ_ONLY_VIEWPORT_QUERY).matches;
// En el servidor y en la hidratación no se sabe el tamaño: se parte del modo completo y se corrige al medir.
const getServerSnapshot = (): boolean => false;

/** `true` en un celular (vertical u horizontal): ahí la app solo consulta, no emite, anula ni crea notas crédito. */
export function useIsReadOnlyViewport(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
