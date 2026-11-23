/**
 * UX11 — textos y reglas puras de móvil y navegación (C-05, C-09, T-03, L-02, CA-02). Solo presentación:
 * ninguna cambia qué se emite ni cuándo se refresca un dato.
 */
import type { QueueFilter } from "@/mappers/queueFilters";

/** C-09: el buscador pide «n.º de factura» (no «número de consulta»). */
export const SEARCH_EMPTY_HINT = "Revise el nombre o el n.º de factura de Provet, o borre la búsqueda.";

/** C-05: bajo 640 px los filtros van plegados tras el botón «Filtros»; desde 640 px no cambia nada. */
export const phoneHidden = (open: boolean): string => (open ? "" : "max-sm:hidden");

/** Vista distinta de «Listas por facturar» + Estados y Tipos marcados: el número del botón «Filtros». */
export const phoneFiltersCount = (view: QueueFilter, states: number, kinds: number): number => (view === "closed" ? 0 : 1) + states + kinds;

/** L-02: solo rutas internas (nunca `//host`, `/\host`, esquemas ni el propio login). */
export function safeReturnPath(raw: string | string[] | undefined | null): string | null {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (/[\u0000-\u001f]/.test(raw)) return null;
  const path = raw.split(/[?#]/)[0];
  return path === "/login" || path.startsWith("/login/") ? null : raw;
}

/** L-02: a dónde se manda a quien tiene la sesión vencida; vuelve a la pantalla donde estaba. */
export function loginUrl(path: string): string {
  const back = safeReturnPath(path);
  return back ? `/login?motivo=expirada&volver=${encodeURIComponent(back)}` : "/login?motivo=expirada";
}

/** T-03: índice de Herramientas; los nombres son los de cada panel en pantalla. */
export const TOOLS_ANCHORS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "herr-dian", label: "Estado DIAN" },
  { id: "herr-bloqueadas", label: "Emisiones bloqueadas" },
  { id: "herr-reparar", label: "Reparar historial" },
  { id: "herr-revertidas", label: "Revertidas" },
  { id: "herr-pendientes", label: "Pendientes antiguos" },
  { id: "herr-auditoria", label: "Auditoría" },
];

/** CA-02: ¿este clic en un enlace saca a la persona de la pantalla con cambios sin guardar? */
export function shouldConfirmLeave(dirty: boolean, currentUrl: string, href: string): boolean {
  if (!dirty) return false;
  let from: URL, to: URL;
  try {
    from = new URL(currentUrl);
    to = new URL(href, from);
  } catch {
    return false;
  }
  if (to.origin !== from.origin) return false;
  return to.pathname !== from.pathname || to.search !== from.search;
}

export const unsavedLeaveText = (changes: number): string => `Tiene ${changes} ${changes === 1 ? "cambio" : "cambios"} sin guardar. ¿Salir sin guardar?`;
