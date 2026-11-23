/**
 * Rol «mapper» — la lista cerrada de rutas que alcanza (puro, sin I/O). Vive aparte de `routeAuthz.ts`, que decide el
 * acceso por requisito; esta decide por ruta, y la usa `proxy.ts`.
 */

/** One entry of the `mapper` role's closed list: a path (exact) and the methods it may use. */
interface MapperRoute {
  readonly path: string;
  readonly methods: readonly string[];
}

const ANY_METHOD: readonly string[] = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];

/**
 * The only paths the `mapper` role reaches. Pages take every method because Next posts the
 * logout / password server actions to the page itself; the APIs are the read of the mapping,
 * its save (the handler narrows it to `items`), the two catalogs the page maps between, and
 * the read-only emission mode the bar shows. Everything else, `/` included, is refused.
 */
const MAPPER_ROUTES: readonly MapperRoute[] = [
  { path: "/settings/mapping", methods: ANY_METHOD },
  { path: "/settings/password", methods: ANY_METHOD },
  { path: "/settings/profile", methods: ANY_METHOD },
  { path: "/ayuda", methods: ["GET", "HEAD"] },
  { path: "/api/catalog-mapping", methods: ["GET", "PUT"] },
  { path: "/api/provet-catalog", methods: ["GET"] },
  { path: "/api/catalogs", methods: ["GET"] },
  { path: "/api/emission-mode", methods: ["GET"] },
];

/** Whether the `mapper` role may reach `pathname` with `method`: exact paths only, no prefixes. */
export function mapperMayReach(pathname: string, method: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return MAPPER_ROUTES.some((route) => route.path === path && route.methods.includes(method));
}
