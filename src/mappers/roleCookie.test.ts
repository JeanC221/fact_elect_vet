import { describe, expect, it } from "vitest";
import { readRoleCookie, navHrefsFor } from "@/mappers/roleCookie";

describe("readRoleCookie — el rol que muestra la pantalla (nunca autoriza nada)", () => {
  it.each([
    ["vet_role=admin", "admin"],
    ["a=1; vet_role=mapper; b=2", "mapper"],
    ["vet_role=user", "user"],
  ])("%s ⇒ %s", (cookie, role) => {
    expect(readRoleCookie(cookie)).toBe(role);
  });

  it.each([[""], ["vet_name=Ana"], ["vet_role="], ["vet_role=root"], ["xvet_role=admin"]])("%j ⇒ null (desconocido, nunca se lee como admin)", (cookie) => {
    expect(readRoleCookie(cookie)).toBeNull();
  });
});

describe("navHrefsFor — los enlaces de la barra por rol", () => {
  it("el mapper ve lo de recepción y además Catálogo, pero no Credenciales", () => {
    expect(navHrefsFor("mapper")).toEqual(["/", "/settings", "/settings/mapping", "/settings/profile", "/ayuda"]);
  });

  it("administración ve todos; recepción, los que no son de administración; sin rol, igual que recepción", () => {
    const all = ["/", "/settings", "/settings/credentials", "/settings/mapping", "/settings/profile", "/ayuda"];
    expect(navHrefsFor("admin")).toEqual(all);
    const reception = ["/", "/settings", "/settings/profile", "/ayuda"];
    expect(navHrefsFor("user")).toEqual(reception);
    expect(navHrefsFor(null)).toEqual(reception);
  });
});
