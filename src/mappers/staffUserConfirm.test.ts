import { describe, expect, it } from "vitest";
import { confirmFor } from "@/mappers/staffUserConfirm";
import { rowActions, type StaffUserRow } from "@/mappers/staffUsersView";

const ME = "11111111-1111-4111-8111-111111111111";
const ana: StaffUserRow = {
  id: "22222222-2222-4222-8222-222222222222", email: "ana@clinica.co", displayName: "Camila", role: "employee",
  active: true, mustChangePassword: false, lastLoginAt: null, lockedUntil: null,
};

describe("UX2 · U-01 — confirmaciones de la tabla de usuarios", () => {
  it("«Restablecer contraseña» pide confirmar: la actual deja de servir y se cierran sus sesiones", () => {
    const c = confirmFor("reset", ana, ME);
    expect(c.title).toBe("¿Restablecer la contraseña de Camila?");
    expect(c.consequence).toContain("La actual deja de servir y se cierran sus sesiones");
    expect(c.confirmLabel).toBe("Restablecer contraseña");
    expect(c.busyLabel).toBe("Restableciendo…");
  });
  it("«Cerrar sesiones» de otra persona avisa que interrumpe una emisión en curso", () => {
    const c = confirmFor("revoke", ana, ME);
    expect(c.title).toBe("¿Cerrar las sesiones de Camila?");
    expect(c.consequence).toContain("Si está emitiendo, se interrumpe");
    expect(c.confirmLabel).toBe("Cerrar sesiones");
  });
  it("sobre la propia cuenta dice que también se cierra esta sesión (el servidor las cierra todas)", () => {
    const c = confirmFor("revoke", { ...ana, id: ME }, ME);
    expect(c.title).toBe("¿Cerrar todas sus sesiones?");
    expect(c.consequence).toContain("incluida esta");
    expect(c.consequence).not.toContain("otras");
    expect(c.confirmLabel).toBe("Cerrar mis sesiones");
  });
  it("«Desactivar» conserva el texto de antes", () => {
    const c = confirmFor("deactivate", ana, ME);
    expect(c.title).toBe("¿Desactivar a Camila?");
    expect(c.consequence).toBe("No podrá entrar y se cierran sus sesiones abiertas. Sus facturas y la auditoría se conservan. Puede reactivarla cuando quiera.");
    expect(c.confirmLabel).toBe("Desactivar");
    expect(c.busyLabel).toBe("Desactivando…");
  });
});

describe("UX2 · U-02 — los dos botones de contraseña se distinguen", () => {
  it("«Escribir contraseña…» junto a «Restablecer contraseña»; en la propia fila, «Cerrar mis sesiones»", () => {
    expect(rowActions(ana, ME).map((a) => a.label)).toEqual(["Escribir contraseña…", "Restablecer contraseña", "Desactivar", "Cerrar sesiones", "Editar nombre", "Eliminar"]);
    expect(rowActions({ ...ana, id: ME }, ME).map((a) => a.label)).toEqual(["Desactivar", "Cerrar mis sesiones", "Editar nombre"]);
  });
  it("«Eliminar» avisa que es definitivo, qué lo impide y qué pasa con la auditoría; propone desactivar", () => {
    const c = confirmFor("delete", ana, ME);
    expect(c.title).toBe("¿Eliminar la cuenta de Camila?");
    expect(c.consequence).toContain("definitivo");
    expect(c.consequence).toContain("Si ya facturó");
    expect(c.consequence).toContain("Desactívela");
    expect(c.consequence).toContain("auditoría");
    expect(c.confirmLabel).toBe("Eliminar cuenta");
    expect(c.busyLabel).toBe("Eliminando…");
  });
});
