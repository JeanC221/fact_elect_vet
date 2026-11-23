import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** UX5 (G-03, G-04, CR-05): the screen names the real sections; no text sends staff to a section that does not exist. */
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe("UX5 — rutas con el nombre real de la sección", () => {
  const files = sources("src").map((p) => [p, readFileSync(p, "utf8")] as const);
  const forbidden: [string, RegExp][] = [
    ["«Mapeo de Catálogo(s)» (la sección es «Catálogo»)", /Ajustes → Mapeo de [Cc]at[aá]logos?/],
    ["«Emisiones Bloqueadas» con mayúscula", /Emisiones Bloqueadas/],
    ["«Ajustes › …» (un solo separador, «→»)", /Ajustes › /],
    ["«Ajustes → Emisiones bloqueadas» (está en Herramientas)", /Ajustes → Emisiones bloqueadas/],
    ["«Configuración» como pantalla", /credenciales en Configuración/],
  ];
  it.each(forbidden)("ningún texto dice %s", (_name, re) => {
    expect(files.filter(([, s]) => re.test(s)).map(([p]) => p)).toEqual([]);
  });
});
