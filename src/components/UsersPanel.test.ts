import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UsersPanel } from "@/components/UsersPanel";
import { UsersTable } from "@/components/UsersTable";
import { UserRenameDialog } from "@/components/UserRenameDialog";
import { UserCreateDrawer } from "@/components/UserCreateDrawer";
import { UserPasswordDialog } from "@/components/UserPasswordDialog";
import type { StaffUserRow } from "@/mappers/staffUsersView";

const ME = "11111111-1111-4111-8111-111111111111";
const row = (extra: Partial<StaffUserRow> = {}): StaffUserRow => ({
  id: "22222222-2222-4222-8222-222222222222", email: "ana@clinica.co", displayName: "Ana Pérez",
  role: "employee", active: true, mustChangePassword: false, lastLoginAt: null, lockedUntil: null, ...extra,
});
const noop = () => {};

describe("UsersPanel · primer pintado", () => {
  const html = renderToStaticMarkup(createElement(UsersPanel, { selfId: ME }));
  it("muestra el esqueleto de la tabla (5 columnas, ocupado, con texto de la espera) y nunca «sin usuarios» antes de leer", () => {
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Cargando usuarios…");
    expect(html).toContain("animate-pulse");
    expect(html).not.toContain("Sin usuarios");
  });
  it("trae el título, las cabeceras del mockup y «Crear usuario»", () => {
    expect(html).toContain("Usuarios");
    for (const th of ["Persona", "Rol", "Estado", "Último ingreso", "Acciones"]) expect(html).toContain(`>${th}<`);
    expect(html).toContain("Crear usuario");
  });
});

describe("UsersTable", () => {
  const html = (users: StaffUserRow[], busyId: string | null = null, now = "2026-11-19T15:00:00.000Z") =>
    renderToStaticMarkup(createElement(UsersTable, { users, selfId: ME, busyId, now: new Date(now), onAction: noop }));
  it("fila activa: nombre, correo, rol de la clínica, «Activa» y los tres botones", () => {
    const m = html([row()]);
    for (const t of ["Ana Pérez", "ana@clinica.co", "Recepción", "Activa", "Escribir contraseña…", "Desactivar", "Cerrar sesiones", "Nunca"]) expect(m).toContain(t);
  });
  it("la propia cuenta: «(usted)» y «Desactivar» apagado con su motivo, sin «Escribir contraseña»", () => {
    const m = html([row({ id: ME, displayName: "Jean Herrán", role: "admin" })]);
    expect(m).toContain("(usted)");
    expect(m).toContain("Administración");
    expect(m).toContain('aria-disabled="true"');
    expect(m).toContain("No puede desactivar su propia cuenta");
    expect(m).not.toContain("Escribir contraseña");
  });
  it("cuenta desactivada: «Desactivada», «Reactivar» y «Eliminar»", () => {
    const m = html([row({ active: false })]);
    expect(m).toContain("Desactivada");
    expect(m).toContain("Reactivar");
    expect(m).toContain("Eliminar");
    expect(m).not.toContain("Cerrar sesiones");
  });
  it("«Eliminar» en recepción y en recepción con catálogo; nunca en administración", () => {
    expect(html([row()])).toContain("Eliminar");
    expect(html([row({ role: "mapper" })])).toContain("Eliminar");
    expect(html([row({ role: "admin" })])).not.toContain("Eliminar");
    expect(html([row({ role: "admin", active: false })])).not.toContain("Eliminar");
  });
  it("fila bloqueada: «Bloqueada hasta 14:32» y «Quitar bloqueo»; en las demás no aparece", () => {
    const m = html([row({ lockedUntil: "2026-11-19T19:32:00.000Z" })]);
    expect(m).toContain("Bloqueada hasta 14:32");
    expect(m).toContain("Quitar bloqueo");
    expect(html([row()])).not.toContain("Quitar bloqueo");
    expect(html([row({ lockedUntil: "2026-11-19T19:32:00.000Z" })], null, "2026-11-19T20:00:00.000Z")).not.toContain("Bloqueada");
  });
  it("«Editar nombre» en cuentas activas, no en desactivadas", () => {
    expect(html([row()])).toContain("Editar nombre");
    expect(html([row({ active: false })])).not.toContain("Editar nombre");
  });
  it("mientras una fila actúa, sus botones quedan deshabilitados", () => {
    const m = html([row()], row().id);
    expect(m).toContain('disabled=""');
    expect(html([row()])).not.toContain('disabled=""');
  });
});

describe("UserCreateDrawer", () => {
  const m = renderToStaticMarkup(createElement(UserCreateDrawer, { open: true, onClose: noop, onSubmit: async () => null }));
  it("nombre, usuario con @38plus.com fijo, rol (solo dos) y la contraseña escrita y repetida; sin clave temporal", () => {
    for (const t of ["Nombre visible", "Usuario", "@38plus.com", "Rol", "Recepción con catálogo", "Administración", "Contraseña", "Repita la contraseña", "Mínimo 10 caracteres", "Ver", "Esta es su contraseña", "Cancelar", "Crear usuario"]) expect(m).toContain(t);
    expect(m.match(/type="password"/g)).toHaveLength(2);
    expect(m).not.toMatch(/temporal/i);
  });
  it("ya no hay campo «Correo» ni se ofrece «Recepción» sola", () => {
    expect(m).not.toContain(">Correo<");
    expect(m).not.toContain('type="email"');
    expect(m).not.toMatch(/>Recepción</);
    expect(m.match(/type="radio"/g)).toHaveLength(2);
  });
  it("el rol que viene marcado es el más acotado (Recepción con catálogo); Administración es una elección", () => {
    const radios = m.match(/<input[^>]*type="radio"[^>]*>/g) ?? [];
    const checkedValues = radios.filter((r) => r.includes('checked=""')).map((r) => /value="([^"]+)"/.exec(r)?.[1]);
    expect(checkedValues).toEqual(["mapper"]);
  });
  it("cerrado no pinta nada", () => {
    expect(renderToStaticMarkup(createElement(UserCreateDrawer, { open: false, onClose: noop, onSubmit: async () => null }))).toBe("");
  });
});

describe("UserRenameDialog", () => {
  const m = renderToStaticMarkup(createElement(UserRenameDialog, { user: row(), onClose: noop, onSubmit: async () => null }));
  it("muestra el nombre actual, el aviso del correo y los dos botones", () => {
    for (const t of ["Editar nombre de Ana Pérez", "Nombre visible", 'value="Ana Pérez"', "El correo no cambia", "Cancelar", "Guardar nombre"]) expect(m).toContain(t);
  });
  it("sin persona no pinta nada", () => {
    expect(renderToStaticMarkup(createElement(UserRenameDialog, { user: null, onClose: noop, onSubmit: async () => null }))).toBe("");
  });
});

describe("capas y límites", () => {
  const files = ["UsersPanel", "UsersTable", "UserCreateDrawer", "UserRenameDialog"];
  it.each(files)("%s no llama a la API directo (va por staffAdminClient)", (name) => {
    const src = readFileSync(`src/components/${name}.tsx`, "utf8");
    expect(src).not.toMatch(/\bfetch\(/);
    expect(src).not.toContain("@/services/apiClient");
  });
  it("las contraseñas no se escriben en consola ni en almacenamiento del navegador", () => {
    for (const f of [...files.map((n) => `src/components/${n}.tsx`), "src/hooks/useStaffUsers.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/console\.|localStorage|sessionStorage/);
    }
  });
  it.each([...files.map((n) => `src/components/${n}.tsx`), "src/hooks/useStaffUsers.ts", "src/services/staffAdminClient.ts", "src/mappers/staffUsersView.ts"])(
    "%s < 150 líneas",
    (f) => expect(readFileSync(f, "utf8").split("\n").length - 1).toBeLessThan(150),
  );
});

describe("UserPasswordDialog", () => {
  const html = (user: StaffUserRow | null) => renderToStaticMarkup(createElement(UserPasswordDialog, { user, onClose: noop, onSubmit: async () => null }));
  it("cerrado no pinta nada", () => expect(html(null)).toBe(""));
  it("abierto: dos campos de contraseña oculta, el mínimo y el aviso del primer ingreso", () => {
    const m = html(row());
    expect(m).toContain("Escribir la contraseña de Ana Pérez");
    expect(m.match(/type="password"/g)).toHaveLength(2);
    expect(m).toContain("Mínimo 10 caracteres");
    expect(m).not.toContain("primer ingreso");
    expect(m).toContain("entra con esta contraseña");
    expect(m).toContain("Guardar contraseña");
  });
});
