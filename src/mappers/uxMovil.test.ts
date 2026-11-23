import { describe, expect, it } from "vitest";
import {
  SEARCH_EMPTY_HINT,
  TOOLS_ANCHORS,
  loginUrl,
  phoneFiltersCount,
  phoneHidden,
  safeReturnPath,
  shouldConfirmLeave,
  unsavedLeaveText,
} from "@/mappers/uxMovil";

describe("UX11 · C-09 el vacío de la búsqueda nombra lo que el buscador pide", () => {
  it("dice «n.º de factura de Provet», no «número de consulta»", () => {
    expect(SEARCH_EMPTY_HINT).toBe("Revise el nombre o el n.º de factura de Provet, o borre la búsqueda.");
  });
});

describe("UX11 · C-05 filtros plegados en el celular", () => {
  it("plegado se oculta bajo 640 px; abierto no", () => {
    expect(phoneHidden(false)).toBe("max-sm:hidden");
    expect(phoneHidden(true)).toBe("");
  });
  it("cuenta la vista distinta de la inicial y cada Estado/Tipo marcado", () => {
    expect(phoneFiltersCount("closed", 0, 0)).toBe(0);
    expect(phoneFiltersCount("all", 0, 0)).toBe(1);
    expect(phoneFiltersCount("closed", 2, 1)).toBe(3);
    expect(phoneFiltersCount("siigo", 1, 1)).toBe(3);
  });
});

describe("UX11 · L-02 volver a donde estaba tras iniciar sesión", () => {
  it("solo acepta rutas internas", () => {
    expect(safeReturnPath("/settings/mapping")).toBe("/settings/mapping");
    expect(safeReturnPath("/settings/tools?x=1#a")).toBe("/settings/tools?x=1#a");
    expect(safeReturnPath("//evil.com")).toBeNull();
    expect(safeReturnPath("/\\evil.com")).toBeNull();
    expect(safeReturnPath("https://evil.com")).toBeNull();
    expect(safeReturnPath("javascript:alert(1)")).toBeNull();
    expect(safeReturnPath("/login")).toBeNull();
    expect(safeReturnPath("")).toBeNull();
    expect(safeReturnPath(undefined)).toBeNull();
    expect(safeReturnPath(["/a", "/b"])).toBeNull();
  });
  it("la URL de entrada lleva el motivo y la ruta", () => {
    expect(loginUrl("/settings/mapping")).toBe("/login?motivo=expirada&volver=%2Fsettings%2Fmapping");
    expect(loginUrl("/login")).toBe("/login?motivo=expirada");
    expect(loginUrl("//evil.com")).toBe("/login?motivo=expirada");
  });
});

describe("UX11 · T-03 índice de Herramientas", () => {
  it("lista los seis paneles con los nombres de la pantalla", () => {
    expect(TOOLS_ANCHORS.map((a) => a.label)).toEqual(["Estado DIAN", "Emisiones bloqueadas", "Reparar historial", "Revertidas", "Pendientes antiguos", "Auditoría"]);
    expect(new Set(TOOLS_ANCHORS.map((a) => a.id)).size).toBe(6);
  });
});

describe("UX11 · CA-02 salir con cambios sin guardar", () => {
  it("pide confirmar solo con cambios y un enlace interno a otra ruta", () => {
    const here = "https://app.test/settings/mapping";
    expect(shouldConfirmLeave(true, here, "/settings/users")).toBe(true);
    expect(shouldConfirmLeave(true, here, "https://app.test/")).toBe(true);
    expect(shouldConfirmLeave(false, here, "/settings/users")).toBe(false);
    expect(shouldConfirmLeave(true, here, "/settings/mapping")).toBe(false);
    expect(shouldConfirmLeave(true, here, "/settings/mapping#x")).toBe(false);
    expect(shouldConfirmLeave(true, here, "https://otro.com/")).toBe(false);
    expect(shouldConfirmLeave(true, here, "mailto:a@b.co")).toBe(false);
  });
  it("el texto cuenta los cambios", () => {
    expect(unsavedLeaveText(1)).toBe("Tiene 1 cambio sin guardar. ¿Salir sin guardar?");
    expect(unsavedLeaveText(3)).toBe("Tiene 3 cambios sin guardar. ¿Salir sin guardar?");
  });
});
