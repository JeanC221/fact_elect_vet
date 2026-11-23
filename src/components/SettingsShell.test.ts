import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * AJ3 — the shared frame of /settings/*: one NavBar, one menu, one content area.
 * The menu only decides links (H-3); `/settings/password` is rendered bare (H-4).
 */

const { pathname } = vi.hoisted(() => ({ pathname: { value: "/settings" } }));

vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));
vi.mock("@/components/NavBar", () => ({ NavBar: () => createElement("header", { "data-testid": "navbar" }, "NAVBAR") }));

import { SettingsShell } from "@/components/SettingsShell";

function render(path: string, session: { role: string | null; mcp: boolean }): string {
  pathname.value = path;
  return renderToStaticMarkup(createElement(SettingsShell, { session, children: createElement("p", null, "CONTENIDO") }));
}

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("SettingsShell", () => {
  it("admin: one NavBar, one menu with the 7 sections, active one marked, content inside", () => {
    const html = render("/settings/users", { role: "admin", mcp: false });
    expect(count(html, "NAVBAR")).toBe(1);
    expect(count(html, "<main")).toBe(1);
    expect(count(html, 'aria-label="Ajustes"')).toBe(1);
    for (const label of ["Conexiones", "Credenciales", "Catálogo", "Usuarios", "Herramientas", "Mi perfil", "Cambiar contraseña"]) {
      expect(html, label).toContain(label);
    }
    expect(html).toMatch(/aria-current="page"[^>]*>(?:<svg[^>]*>.*?<\/svg>)?Usuarios/);
    expect(count(html, 'aria-current="page"')).toBe(1);
    expect(html).toContain("CONTENIDO");
  });

  it("reception never gets an administration link, and sees the note instead", () => {
    const html = render("/settings", { role: "employee", mcp: false });
    for (const label of ["Credenciales", "Catálogo", "Usuarios", "Herramientas"]) {
      expect(html.replace("Credenciales, catálogo y usuarios: solo administración.", ""), label).not.toContain(label);
    }
    expect(html).toContain("Credenciales, catálogo y usuarios: solo administración.");
    expect(html).toContain("Mi perfil");
  });

  it("unknown or missing role is shown the reception menu (fail closed)", () => {
    for (const role of [null, "", "root"]) {
      const html = render("/settings", { role, mcp: false });
      expect(html).not.toContain("/settings/users");
    }
  });

  it("/settings/password con sesión temporal (mcp) se ve sin marco: sin NavBar, sin menú, sin <main> extra (H-4)", () => {
    for (const session of [{ role: "admin", mcp: true }, { role: "employee", mcp: true }]) {
      const html = render("/settings/password", session);
      expect(html).toBe("<p>CONTENIDO</p>");
    }
  });

  it("UX11 · P-01: el cambio voluntario de contraseña (sin mcp) lleva el marco de Ajustes", () => {
    for (const role of ["admin", "employee"]) {
      const html = render("/settings/password", { role, mcp: false });
      expect(count(html, "NAVBAR")).toBe(1);
      expect(count(html, 'aria-label="Ajustes"')).toBe(1);
      expect(html).toContain("CONTENIDO");
    }
  });

  it("an mcp session never gets a menu, even off the password path", () => {
    const html = render("/settings", { role: "admin", mcp: true });
    expect(html).not.toContain('aria-label="Ajustes"');
    expect(html).not.toContain("/settings/users");
    expect(html).toContain("CONTENIDO");
  });
});

describe("settings pages do not draw their own frame (AJ3)", () => {
  const read = (rel: string) => readFileSync(join(process.cwd(), "src/app/settings", rel), "utf8");
  it.each(["page.tsx", "credentials/page.tsx", "mapping/page.tsx", "users/page.tsx", "profile/page.tsx"])("%s: no NavBar, no <main>, no «Ajustes»/«Inicio» back button", (rel) => {
    const src = read(rel);
    expect(src).not.toMatch(/NavBar/);
    expect(src).not.toMatch(/<main[\s>]/);
    expect(src).not.toMatch(/ArrowLeft/);
  });

  it("the layout applies the shell from the verified session; password keeps its own page", () => {
    const layout = read("layout.tsx");
    expect(layout).toContain("SettingsShell");
    expect(layout).toContain("verifySession");
    expect(read("password/page.tsx")).not.toMatch(/SettingsShell/);
  });
});
