/**
 * AJ2 — pure navigation for Ajustes: which sections a role is SHOWN and which one is active.
 *
 * This decides links, never access (H-3): `ADMIN_ONLY_RULES` in `proxy.ts` + `requireAdmin`
 * in the APIs stay the policy. Anything that is not exactly `admin` is shown the reception
 * menu (fail closed), and a temporary-password (`mcp`) session gets no menu (H-4).
 * Names are the ones the help cites (H-6) and the URLs do not change (P-AJ2).
 */

export type SettingsSectionId =
  | "connections"
  | "credentials"
  | "catalog"
  | "users"
  | "tools"
  | "profile"
  | "password";

export type SettingsGroupLabel = "General" | "Administración" | "Mi cuenta";

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  href: string;
  group: SettingsGroupLabel;
  /** Shown only to the administrator. */
  admin: boolean;
  /** Also shown to the `mapper` role (the three sections it reaches). */
  mapper?: true;
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: "connections", label: "Conexiones", href: "/settings", group: "General", admin: false },
  { id: "credentials", label: "Credenciales", href: "/settings/credentials", group: "Administración", admin: true },
  { id: "catalog", label: "Catálogo", href: "/settings/mapping", group: "Administración", admin: true, mapper: true },
  { id: "users", label: "Usuarios", href: "/settings/users", group: "Administración", admin: true },
  { id: "tools", label: "Herramientas", href: "/settings/tools", group: "Administración", admin: true },
  { id: "profile", label: "Mi perfil", href: "/settings/profile", group: "Mi cuenta", admin: false, mapper: true },
  { id: "password", label: "Cambiar contraseña", href: "/settings/password", group: "Mi cuenta", admin: false, mapper: true },
];

export const ADMIN_SECTION_IDS: readonly SettingsSectionId[] = SETTINGS_SECTIONS.filter((s) => s.admin).map((s) => s.id);

export const RECEPTION_ADMIN_NOTE = "Credenciales, catálogo y usuarios: solo administración.";
export const MAPPER_NOTE = "Su cuenta solo permite mapear productos.";

export interface SettingsMenuGroup {
  label: SettingsGroupLabel;
  items: SettingsSection[];
}

export interface SettingsMenu {
  visible: boolean;
  groups: SettingsMenuGroup[];
  /** Line shown under the menu to reception; null for the administrator. */
  note: string | null;
}

export function settingsMenuFor(session: { role: string | null | undefined; mcp: boolean }): SettingsMenu {
  if (session.mcp) return { visible: false, groups: [], note: null };
  const isAdmin = session.role === "admin";
  const isMapper = session.role === "mapper";
  const groups: SettingsMenuGroup[] = [];
  for (const s of SETTINGS_SECTIONS) {
    if (isMapper ? !s.mapper : s.admin && !isAdmin) continue;
    const last = groups[groups.length - 1];
    if (last && last.label === s.group) last.items.push(s);
    else groups.push({ label: s.group, items: [s] });
  }
  return { visible: true, groups, note: isAdmin ? null : isMapper ? MAPPER_NOTE : RECEPTION_ADMIN_NOTE };
}

/** Section a pathname belongs to (`/settings` exactly, or a segment prefix of the others); null elsewhere. */
export function activeSection(pathname: string): SettingsSectionId | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let best: SettingsSection | null = null;
  for (const s of SETTINGS_SECTIONS) {
    const hit = s.href === "/settings" ? path === "/settings" : path === s.href || path.startsWith(`${s.href}/`);
    if (hit && (!best || s.href.length > best.href.length)) best = s;
  }
  return best ? best.id : null;
}
