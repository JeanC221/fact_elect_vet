import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  ADMIN_SECTION_IDS,
  RECEPTION_ADMIN_NOTE,
  SETTINGS_SECTIONS,
  activeSection,
  settingsMenuFor,
} from "./settingsNav";

/**
 * AJ2 — which links the Ajustes menu shows. It is NOT an access rule (H-3): that stays in
 * `ADMIN_ONLY_RULES` + `requireAdmin`. Here we only pin what each role sees.
 */

const ids = (m: ReturnType<typeof settingsMenuFor>) => m.groups.flatMap((g) => g.items.map((i) => i.id));
const hrefs = (m: ReturnType<typeof settingsMenuFor>) => m.groups.flatMap((g) => g.items.map((i) => i.href));

describe("settingsMenuFor", () => {
  it("admin: three groups in order, all seven sections", () => {
    const m = settingsMenuFor({ role: "admin", mcp: false });
    expect(m.visible).toBe(true);
    expect(m.groups.map((g) => g.label)).toEqual(["General", "Administración", "Mi cuenta"]);
    expect(ids(m)).toEqual(["connections", "credentials", "catalog", "users", "tools", "profile", "password"]);
    expect(m.note).toBeNull();
  });

  it("reception NEVER receives an administration section and gets the note", () => {
    const m = settingsMenuFor({ role: "employee", mcp: false });
    expect(ids(m)).toEqual(["connections", "profile", "password"]);
    for (const id of ADMIN_SECTION_IDS) expect(ids(m)).not.toContain(id);
    expect(m.groups.map((g) => g.label)).toEqual(["General", "Mi cuenta"]);
    expect(m.note).toBe(RECEPTION_ADMIN_NOTE);
    expect(RECEPTION_ADMIN_NOTE).toBe("Credenciales, catálogo y usuarios: solo administración.");
  });

  it("an unknown or missing role is treated as reception (fail closed)", () => {
    for (const role of [undefined, null, "", "root", "ADMIN"]) {
      const m = settingsMenuFor({ role: role as string | undefined, mcp: false });
      for (const id of ADMIN_SECTION_IDS) expect(ids(m)).not.toContain(id);
    }
  });

  it("a temporary-password (mcp) session gets no menu at all (H-4)", () => {
    for (const role of ["admin", "employee"]) {
      const m = settingsMenuFor({ role, mcp: true });
      expect(m.visible).toBe(false);
      expect(m.groups).toEqual([]);
      expect(m.note).toBeNull();
    }
  });
});

describe("SETTINGS_SECTIONS", () => {
  it("keeps the section names the help cites (H-6)", () => {
    const labels = SETTINGS_SECTIONS.map((s) => s.label);
    for (const l of ["Conexiones", "Credenciales", "Catálogo", "Usuarios", "Herramientas", "Mi perfil", "Cambiar contraseña"]) {
      expect(labels).toContain(l);
    }
  });

  it("URLs do not change (P-AJ2) and ids/hrefs are unique", () => {
    const byId = Object.fromEntries(SETTINGS_SECTIONS.map((s) => [s.id, s.href]));
    expect(byId).toMatchObject({
      connections: "/settings",
      credentials: "/settings/credentials",
      catalog: "/settings/mapping",
      users: "/settings/users",
      tools: "/settings/tools",
      profile: "/settings/profile",
      password: "/settings/password",
    });
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.href)).size).toBe(SETTINGS_SECTIONS.length);
  });

  it("every menu route exists as a page", () => {
    for (const s of SETTINGS_SECTIONS) {
      expect(existsSync(join(process.cwd(), "src/app", s.href, "page.tsx")), s.href).toBe(true);
    }
  });

  it("administration sections are exactly the admin-only ones", () => {
    expect(SETTINGS_SECTIONS.filter((s) => s.admin).map((s) => s.id).sort()).toEqual([...ADMIN_SECTION_IDS].sort());
  });
});

describe("activeSection", () => {
  it.each([
    ["/settings", "connections"],
    ["/settings/", "connections"],
    ["/settings/credentials", "credentials"],
    ["/settings/mapping", "catalog"],
    ["/settings/mapping/", "catalog"],
    ["/settings/users", "users"],
    ["/settings/tools", "tools"],
    ["/settings/profile", "profile"],
    ["/settings/password", "password"],
    ["/settings/users/abc", "users"],
  ])("%s → %s", (path, id) => {
    expect(activeSection(path)).toBe(id);
  });

  it("returns null outside Ajustes and does not match look-alike prefixes", () => {
    expect(activeSection("/")).toBeNull();
    expect(activeSection("/settingsx")).toBeNull();
    expect(activeSection("/settings/usersx")).toBeNull();
    expect(activeSection("/api/settings/users")).toBeNull();
  });

  it("only `connections` marks the exact `/settings` path", () => {
    const m = settingsMenuFor({ role: "admin", mcp: false });
    expect(hrefs(m)).toContain("/settings");
  });
});

describe("settingsMenuFor — rol de recepción con catálogo", () => {
  it("ve lo de recepción y además Catálogo; nunca Credenciales, Usuarios ni Herramientas; con su nota", () => {
    const m = settingsMenuFor({ role: "mapper", mcp: false });
    const shown = m.groups.flatMap((g) => g.items.map((i) => i.id));
    expect(shown).toEqual(["connections", "catalog", "profile", "password"]);
    expect(m.note).toBe("Credenciales y usuarios: solo administración.");
  });

  it("con contraseña temporal no hay menú, como para cualquier rol", () => {
    expect(settingsMenuFor({ role: "mapper", mcp: true }).visible).toBe(false);
  });
});
