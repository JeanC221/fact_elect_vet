import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * AJ3 puso en `/settings/*` una sola barra (NavBar) con el chip de modo y «Cerrar sesión». Estas dos páginas, anteriores al
 * marco, repetían ambos en su encabezado: dos chips y dos «Cerrar sesión» a la vez. El encabezado de la página lleva solo
 * el título y lo propio de la pantalla. (`/settings/password` sí conserva su salida: con sesión temporal se muestra sin marco.)
 */
const PAGES = ["credentials", "mapping"];

describe("/settings/*: la barra del marco no se repite en el encabezado de la página", () => {
  for (const page of PAGES) {
    const src = readFileSync(resolve(__dirname, `../app/settings/${page}/page.tsx`), "utf8");
    it(`${page}: sin «Cerrar sesión» propio`, () => {
      expect(src).not.toContain("logoutAction");
      expect(src).not.toContain("Cerrar sesión");
    });
    it(`${page}: sin el chip de modo propio (lo pone la barra)`, () => {
      expect(src).not.toContain("EmissionModeBadge");
    });
  }
});
