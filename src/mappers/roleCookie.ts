/**
 * El rol de la sesión tal como lo deja la cookie legible `vet_role` (solo presentación: qué enlaces y qué
 * secciones dibuja la pantalla). No autoriza nada: el servidor valida la cookie HttpOnly en cada ruta y en el proxy.
 * Un valor desconocido es `null`, nunca administración.
 */
export type RoleCookie = "admin" | "mapper" | "user";

export function readRoleCookie(cookies: string): RoleCookie | null {
  const hit = cookies.split("; ").find((c) => c.startsWith("vet_role="));
  const value = hit ? hit.slice("vet_role=".length) : null;
  return value === "admin" || value === "mapper" || value === "user" ? value : null;
}

/** Enlaces de la barra principal, en su orden, y cuáles ve cada rol. `admin: true` = solo administración. */
const NAV_LINKS: readonly { href: string; admin?: true; mapper?: true }[] = [
  { href: "/" },
  { href: "/settings" },
  { href: "/settings/credentials", admin: true },
  { href: "/settings/mapping", admin: true, mapper: true },
  { href: "/settings/profile", mapper: true },
  { href: "/ayuda", mapper: true },
];

/** Hrefs de la barra para el rol: el mapper solo los suyos (los demás los niega el proxy); sin rol, como recepción. */
export function navHrefsFor(role: RoleCookie | null): string[] {
  return NAV_LINKS.filter((l) => (role === "mapper" ? l.mapper : role === "admin" || !l.admin)).map((l) => l.href);
}
