/**
 * Rol «mapper» (recepción con catálogo) — lo ÚNICO que alcanza además de lo de recepción (puro, sin I/O). Lo usa
 * `proxy.ts`: la regla de administración de esas dos rutas no le aplica. Rutas exactas, sin prefijos.
 *   - la página `/settings/mapping` (todos los métodos: Next manda a la página sus acciones, como «Cerrar sesión»);
 *   - `PUT /api/catalog-mapping`, que el servidor reduce a `items` (`catalogMappingScope.ts`).
 * Todo lo demás de administración (credenciales, usuarios, herramientas, sincronizar catálogos, claves…) sigue negado.
 */
const EXTRA: readonly { path: string; methods: readonly string[] | "any" }[] = [
  { path: "/settings/mapping", methods: "any" },
  { path: "/api/catalog-mapping", methods: ["PUT"] },
];

/** Whether the `mapper` role escapes the admin-only rule for `pathname` with `method`. */
export function mapperExtraAccess(pathname: string, method: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return EXTRA.some((r) => r.path === path && (r.methods === "any" || r.methods.includes(method)));
}
