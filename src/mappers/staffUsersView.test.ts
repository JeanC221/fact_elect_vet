import { describe, expect, it } from "vitest";
import {
  actionErrorTitle,
  formatLastLogin,
  parseUsersResponse,
  roleLabel,
  rosterSummary,
  rowActions,
  formatLockedUntil,
  hiddenCount,
  isLocked,
  visibleUsers,
  type StaffUserRow,
} from "@/mappers/staffUsersView";

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

const user = (extra: Partial<StaffUserRow> = {}): StaffUserRow => ({
  id: ID_B,
  email: "ana@clinica.co",
  displayName: "Ana Pérez",
  role: "employee",
  active: true,
  mustChangePassword: false,
  lastLoginAt: null,
  lockedUntil: null,
  ...extra,
});

describe("parseUsersResponse", () => {
  const wire = (extra: Record<string, unknown> = {}) => ({
    id: ID_B, email: "ana@clinica.co", displayName: "Ana Pérez", role: "employee",
    active: true, mustChangePassword: false, lastLoginAt: "2026-11-19T13:02:00.000Z", lockedUntil: null, ...extra,
  });
  it("lee la lista y descarta cualquier campo que no sea de la fila (un hash jamás llega a la pantalla)", () => {
    const rows = parseUsersResponse({ users: [wire({ passwordHash: "scrypt$x" })] });
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("scrypt");
  });
  it("un campo obligatorio ausente o un rol desconocido ⇒ null (no se pinta una lista a medias)", () => {
    const { active: _active, ...sinActive } = wire();
    void _active;
    expect(parseUsersResponse({ users: [sinActive] })).toBeNull();
    expect(parseUsersResponse({ users: [wire({ role: "owner" })] })).toBeNull();
    expect(parseUsersResponse({})).toBeNull();
    expect(parseUsersResponse(null)).toBeNull();
  });
  it("lockedUntil ausente ⇒ null (la API de UP2 siempre lo manda: no se supone «sin bloqueo»)", () => {
    const { lockedUntil: _l, ...sinLock } = wire();
    void _l;
    expect(parseUsersResponse({ users: [sinLock] })).toBeNull();
    expect(parseUsersResponse({ users: [wire({ lockedUntil: "2026-11-19T19:32:00.000Z" })] })?.[0].lockedUntil).toBe("2026-11-19T19:32:00.000Z");
  });
  it("lista vacía es válida", () => {
    expect(parseUsersResponse({ users: [] })).toEqual([]);
  });
});

describe("textos", () => {
  it("roles con los nombres de la clínica", () => {
    expect(roleLabel("admin")).toBe("Administración");
    expect(roleLabel("employee")).toBe("Recepción");
    expect(roleLabel("mapper")).toBe("Recepción con catálogo");
  });
  it("resumen del equipo", () => {
    const rows = [user({ role: "admin" }), user({ role: "admin" }), user(), user(), user({ active: false })];
    expect(rosterSummary(rows)).toBe("2 administración · 3 recepción");
    expect(rosterSummary([])).toBe("Sin usuarios");
  });
  it("título del error nombra la acción y a la persona", () => {
    expect(actionErrorTitle("deactivate", "Laura Prueba")).toBe("No se puede desactivar a Laura Prueba");
    expect(actionErrorTitle("delete", "Laura Prueba")).toBe("No se pudo eliminar la cuenta de Laura Prueba");
    expect(actionErrorTitle("setPassword", "Ana")).toBe("No se pudo cambiar la contraseña de Ana");
    expect(actionErrorTitle("reset", "Ana")).toBe("No se pudo restablecer la contraseña de Ana");
    expect(actionErrorTitle("reactivate", "Ana")).toBe("No se pudo reactivar a Ana");
    expect(actionErrorTitle("revoke", "Ana")).toBe("No se pudieron cerrar las sesiones de Ana");
    expect(actionErrorTitle("unlock", "Ana")).toBe("No se pudo quitar el bloqueo de Ana");
    expect(actionErrorTitle("rename", "Ana")).toBe("No se pudo cambiar el nombre de Ana");
  });
  it("con el filtro, el resumen dice «activas»", () => {
    const rows = [user({ role: "admin" }), user(), user({ active: false })];
    expect(rosterSummary(visibleUsers(rows, true), true)).toBe("1 administración · 1 recepción activas");
  });
});

describe("formatLastLogin (zona America/Bogota)", () => {
  // 2026-11-19 15:00 UTC = 10:00 en Bogotá
  const now = new Date("2026-11-19T15:00:00.000Z");
  it("hoy, ayer, días, meses y nunca", () => {
    expect(formatLastLogin("2026-11-19T13:02:00.000Z", now)).toBe("hoy 08:02");
    expect(formatLastLogin("2026-11-18T22:40:00.000Z", now)).toBe("ayer 17:40");
    expect(formatLastLogin("2026-11-16T15:00:00.000Z", now)).toBe("hace 3 días");
    expect(formatLastLogin("2026-09-19T15:00:00.000Z", now)).toBe("hace 2 meses");
    expect(formatLastLogin(null, now)).toBe("Nunca");
  });
  it("de noche la fecha no salta al día UTC siguiente", () => {
    // 2026-11-20 02:30 UTC = 19 nov 21:30 en Bogotá ⇒ sigue siendo «hoy»
    expect(formatLastLogin("2026-11-20T02:30:00.000Z", new Date("2026-11-20T03:00:00.000Z"))).toBe("hoy 21:30");
  });
  it("una fecha ilegible no inventa un valor", () => {
    expect(formatLastLogin("no-es-fecha", now)).toBe("—");
  });
});

describe("rowActions", () => {
  it("cuenta activa de otra persona: restablecer, desactivar y cerrar sesiones", () => {
    expect(rowActions(user(), ID_A).map((a) => a.id)).toEqual(["setPassword", "reset", "deactivate", "revoke", "rename", "delete"]);
    expect(rowActions(user(), ID_A).every((a) => a.disabledReason === undefined)).toBe(true);
  });
  it("la propia cuenta: «Desactivar» apagado con el motivo y sin «Restablecer»", () => {
    const acts = rowActions(user({ id: ID_A }), ID_A);
    expect(acts.map((a) => a.id)).toEqual(["deactivate", "revoke", "rename"]);
    expect(acts[0].disabledReason).toBe("No puede desactivar su propia cuenta");
  });
  it("cuenta desactivada: «Reactivar» y «Eliminar»", () => {
    expect(rowActions(user({ active: false }), ID_A).map((a) => a.id)).toEqual(["reactivate", "delete"]);
  });
  it("«Eliminar» nunca en una cuenta de administración, activa o no (ni en la propia)", () => {
    for (const active of [true, false]) {
      expect(rowActions(user({ role: "admin", active }), ID_A).map((a) => a.id)).not.toContain("delete");
    }
    expect(rowActions(user({ id: ID_A, role: "admin" }), ID_A).map((a) => a.id)).not.toContain("delete");
  });
  it("«Eliminar» en una cuenta de recepción con catálogo", () => {
    expect(rowActions(user({ role: "mapper" }), ID_A).map((a) => a.id)).toContain("delete");
  });
});

describe("bloqueo y filtro (UP4)", () => {
  const now = new Date("2026-11-19T19:00:00.000Z"); // 14:00 Bogotá
  const lock = "2026-11-19T19:32:00.000Z"; // 14:32 Bogotá
  it("isLocked: solo si el bloqueo es futuro; vencido o ilegible ⇒ no", () => {
    expect(isLocked(user({ lockedUntil: lock }), now)).toBe(true);
    expect(isLocked(user({ lockedUntil: "2026-11-19T18:00:00.000Z" }), now)).toBe(false);
    expect(isLocked(user({ lockedUntil: "no-es-fecha" }), now)).toBe(false);
    expect(isLocked(user(), now)).toBe(false);
  });
  it("formatLockedUntil en hora de Bogotá", () => {
    expect(formatLockedUntil(lock)).toBe("14:32");
  });
  it("«Quitar bloqueo» solo en filas bloqueadas y va primero", () => {
    expect(rowActions(user({ lockedUntil: lock }), ID_A, now).map((a) => a.id)).toEqual(["unlock", "setPassword", "reset", "deactivate", "revoke", "rename", "delete"]);
    expect(rowActions(user(), ID_A, now).map((a) => a.id)).not.toContain("unlock");
  });
  it("una cuenta desactivada no ofrece «Editar nombre» ni «Quitar bloqueo»", () => {
    expect(rowActions(user({ active: false, lockedUntil: lock }), ID_A, now).map((a) => a.id)).toEqual(["reactivate", "delete"]);
  });
  it("visibleUsers / hiddenCount", () => {
    const rows = [user(), user({ active: false }), user({ active: false })];
    expect(visibleUsers(rows, true)).toHaveLength(1);
    expect(visibleUsers(rows, false)).toHaveLength(3);
    expect(hiddenCount(rows)).toBe(2);
    expect(hiddenCount([user()])).toBe(0);
  });
});
