import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AYUDA_PENDIENTE,
  DIA_RECEPCION,
  GLOSARIO,
  NOTA_PERSONAL_ADMIN,
  PANTALLAS,
  REGLA_DE_ORO,
  RUTINA_ADMIN,
  TEXTO_EN_REVISION,
  pantallasDe,
  pendientesDeRevision,
  terminoPorId,
  terminosVisibles,
  textoPlano,
  trozosDeTexto,
  type AyudaPantalla,
} from "@/content/ayuda";

const SRC = path.resolve(__dirname, "..");

function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? archivos(p) : /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) && !p.endsWith(path.join("content", "ayuda.ts")) ? [p] : [];
  });
}
const FUENTES = archivos(SRC);
const CODIGO = FUENTES.map((f) => readFileSync(f, "utf8")).join("\n");

/** Pantallas cuya ayuda no cuelga de un botón propio: se leen en el panel de otra pantalla y en /ayuda. */
const SOLO_EN_LA_GUIA = ["anular", "pagos", "usuarios"];

const TODOS_LOS_TEXTOS = (): string[] => [
  ...DIA_RECEPCION,
  ...RUTINA_ADMIN,
  NOTA_PERSONAL_ADMIN,
  REGLA_DE_ORO,
  ...PANTALLAS.flatMap((p) => [p.titulo, p.paraQue, ...p.pasos, ...p.fallas, ...(p.nota ? [p.nota] : [])]),
  ...GLOSARIO.map((t) => t.globo),
];

describe("ayuda · cada pantalla tiene su ayuda", () => {
  it("ids únicos y con las dos guías", () => {
    const ids = PANTALLAS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(pantallasDe("recepcion").map((p) => p.id)).toEqual(["cola", "facturar", "historial", "anular", "notas", "entrar"]);
    expect(pantallasDe("admin").map((p) => p.id)).toEqual(["conexiones", "inicio", "credenciales", "catalogo", "paneles", "pagos", "usuarios"]);
  });

  it("toda pantalla (salvo las de la guía) tiene su botón «¿Cómo funciona?» montado en el código", () => {
    for (const p of PANTALLAS.filter((x) => !SOLO_EN_LA_GUIA.includes(x.id))) {
      const montada = CODIGO.includes(`pantalla="${p.id}"`) || CODIGO.includes(`pantallaPorId("${p.id}")`);
      expect(montada, `la pantalla «${p.id}» no tiene AyudaBoton ni panel de ayuda`).toBe(true);
    }
  });

  it("estructura fija: 1 línea, 3-5 pasos, 1-3 viñetas (menos el panel de paneles y pagos pendiente)", () => {
    for (const p of PANTALLAS.filter((x) => x.pendienteMotivo === undefined)) {
      expect(p.paraQue.length, p.id).toBeGreaterThan(0);
      expect(p.paraQue.split(/(?<=[.!?])\s/).length, `${p.id}: «Para qué sirve» es 1 frase`).toBeLessThanOrEqual(2);
      if (!p.listaEnVezDePasos) {
        expect(p.pasos.length, `${p.id} pasos`).toBeGreaterThanOrEqual(3);
        expect(p.pasos.length, `${p.id} pasos`).toBeLessThanOrEqual(5);
      }
      expect(p.fallas.length, `${p.id} fallas`).toBeGreaterThanOrEqual(1);
      expect(p.fallas.length, `${p.id} fallas`).toBeLessThanOrEqual(3);
    }
  });

  it("usuarios: aprobado por Jean (U4, 2026-11-19) y cita los botones reales", () => {
    const u = PANTALLAS.find((p) => p.id === "usuarios")!;
    expect(u.audiencia).toBe("admin");
    expect(u.estado).toBe("aprobado");
    expect(pendientesDeRevision()).not.toContain("pantalla:usuarios");
    expect(u.pasos.join(" ")).toContain("Crear usuario");
  });

  it("pagos y formas de pago: escrita y aprobada (A2, Jean 2026-11-16)", () => {
    const pagos = PANTALLAS.find((p) => p.id === "pagos")!;
    expect(pagos.pendienteMotivo).toBeUndefined();
    expect(pagos.estado).toBe("aprobado");
    expect(pagos.pasos.join(" ")).toContain("Recibo hecho");
  });
});

describe("ayuda · glosario", () => {
  it("ids únicos; globo de máximo 2 frases", () => {
    const ids = GLOSARIO.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const t of GLOSARIO) {
      expect(t.globo.split(/(?<=[.!?])\s/).length, `${t.id}: globo de más de 2 frases`).toBeLessThanOrEqual(2);
    }
  });

  it("los términos que cita una pantalla están definidos en el glosario", () => {
    for (const p of PANTALLAS) for (const id of p.terminos ?? []) expect(terminoPorId(id), `${p.id} cita «${id}»`).toBeDefined();
  });

  it("cada «?» (term=\"…\") del código apunta a un término definido", () => {
    const usados = [...CODIGO.matchAll(/term="([a-z-]+)"/g)].map((m) => m[1]);
    expect(usados.length).toBeGreaterThan(0);
    for (const id of usados) expect(terminoPorId(id), `<AyudaGlobo term="${id}"> no existe en el glosario`).toBeDefined();
  });

  it("cada término del glosario se llama como en pantalla (nombre exacto en el código)", () => {
    // «Pruebas / Producción» es la unión de dos etiquetas; «Puesto» y «CUFE» son palabras sueltas del glosario.
    const sueltas = new Set(["modo", "puesto", "cufe", "revisando", "sin-verificar", "emitiendo"]);
    for (const t of GLOSARIO.filter((x) => !sueltas.has(x.id))) {
      expect(CODIGO.toLowerCase(), `«${t.termino}» no sale en ninguna pantalla`).toContain(t.termino.toLowerCase());
    }
  });
});

describe("ayuda · lo que se dice sale tal cual en pantalla", () => {
  // Nombres en negrita que NO son un botón o estado literal (secciones, rutas, atajos).
  const NO_LITERALES = new Set(["Cola", "Ajustes → Conexiones", "Ajustes → Herramientas", "Sí, emitir $…", "Ajustes", "Conexiones", "Historial"]);
  it("cada **negrita** existe literal en el código", () => {
    const faltan: string[] = [];
    for (const s of TODOS_LOS_TEXTOS()) {
      for (const t of trozosDeTexto(s).filter((x) => x.negrita)) {
        const nombre = t.texto.replace(/:$/, "");
        if (NO_LITERALES.has(nombre)) continue;
        if (!CODIGO.toLowerCase().includes(nombre.toLowerCase())) faltan.push(nombre);
      }
    }
    expect([...new Set(faltan)]).toEqual([]);
  });

  it("«Sí, emitir $…» existe por partes (el importe cambia)", () => {
    expect(CODIGO).toContain("Sí, emitir");
  });

  // Plan CF · CF7: el botón del cajón ya no lleva el monto («Emitir factura»); solo «Ajustes → Conexiones» va por partes.
  it("«Ajustes → Conexiones» existe por partes", () => {
    expect(CODIGO).toContain("Conexiones");
  });

  it("negritas balanceadas y sin jerga", () => {
    const JERGA = /\b(claim|409|idempoten|payload|API|Draft|endpoint|token|JWT)\b/i;
    for (const s of TODOS_LOS_TEXTOS()) {
      expect(s.split("**").length % 2, `negrita sin cerrar: ${s}`).toBe(1);
      expect(JERGA.test(textoPlano(s)), `jerga en: ${s}`).toBe(false);
    }
  });

  it("frases cortas (máx. ~25 palabras por frase)", () => {
    for (const s of TODOS_LOS_TEXTOS()) {
      for (const frase of textoPlano(s).split(/(?<=[.!?:])\s/)) {
        expect(frase.split(/\s+/).length, `frase larga: ${frase}`).toBeLessThanOrEqual(25);
      }
    }
  });
});

describe("ayuda · textos por revisar", () => {
  it("lista las pendientes de aprobación de Jean (hoy ninguna: Jean aprobó «Solo con su documento» el 2026-11-22)", () => {
    // Si esta lista cambia, cambió lo que se oculta al personal: avísele a Jean.
    expect(pendientesDeRevision()).toEqual([]);
  });

  it("Plan CE · CE7: «Solo con su documento» está aprobado y la pantalla del cajón lo muestra", () => {
    const facturar = PANTALLAS.find((p) => p.id === "facturar")!;
    expect(facturar.terminos).toContain("solo-documento");
    expect(terminoPorId("solo-documento")?.estado).toBe("aprobado");
    expect(terminosVisibles(facturar).map((t) => t.id)).toEqual(expect.arrayContaining(["solo-documento", "nombre-distinto"]));
    // Lo que el cajón dice en pantalla (DrawerCustomerBlock) y el globo hablan de lo mismo.
    expect(textoPlano(terminoPorId("solo-documento")!.globo)).toContain("solo con su documento");
  });

  it("Plan V · V5.3: «Sin finalizar» y «Ya facturadas» viven en «Otras», no son un estado de la columna", () => {
    const cola = PANTALLAS.find((p) => p.id === "cola")!;
    const texto = [cola.paraQue, ...cola.pasos, ...cola.fallas].join(" ");
    expect(texto).toContain("**Otras**");
    expect(texto).toContain("**Sin finalizar en Provet**");
    expect(texto).toContain("**Ya facturadas en Siigo**");
    expect(texto).not.toMatch(/Dice \*\*(Sin finalizar en Provet|Ya facturada en Siigo)\*\*/);
    expect(terminoPorId("sin-finalizar")!.globo).toContain("**Listas por facturar**");
    expect(terminoPorId("sin-finalizar")!.globo).not.toContain("a **Por facturar**");
  });

  it("Plan V · V5.3: «Ya está en Siigo» está aprobado (Jean, 2026-11-21) y la cola lo muestra", () => {
    const cola = PANTALLAS.find((p) => p.id === "cola")!;
    expect(terminoPorId("ya-esta-en-siigo")?.estado).toBe("aprobado");
    expect(cola.terminos).toContain("ya-esta-en-siigo");
    expect(terminosVisibles(cola).map((t) => t.id)).toContain("ya-esta-en-siigo");
    expect(terminoPorId("ya-esta-en-siigo")!.globo).toContain("**Descartadas**");
  });

  it("Plan UP · UP5: los términos de Usuarios están aprobados y la pantalla los cita", () => {
    const ids = ["quitar-bloqueo", "editar-nombre", "ocultar-desactivadas"];
    for (const id of ids) {
      expect(terminoPorId(id)?.estado, id).toBe("aprobado");
      expect(PANTALLAS.find((p) => p.id === "usuarios")!.terminos).toContain(id);
    }
    expect(terminoPorId("quitar-bloqueo")!.globo).toContain("15 minutos");
    expect(terminoPorId("editar-nombre")!.globo).toContain("volver a entrar");
  });

  it("Plan PC · PC3: «Recargar» está aprobado y sale en la cola", () => {
    expect(terminoPorId("comprobante-cambio")?.estado).toBe("aprobado");
    const cola = PANTALLAS.find((p) => p.id === "cola")!;
    expect(terminosVisibles(cola).map((t) => t.id)).toContain("comprobante-cambio");
  });

  it("Plan NC · NC4: «Falta la factura» y «Hacer en Siigo Nube» se explican por separado", () => {
    const notas = PANTALLAS.find((p) => p.id === "notas")!;
    const texto = [...notas.pasos, ...notas.fallas].join(" ");
    expect(texto).toMatch(/\*\*Falta la factura\*\*.*posterior/);
    expect(texto).toMatch(/\*\*Hacer en Siigo Nube\*\*.*anterior al inicio.*No la emita aquí/);
    expect(notas.terminos).toContain("hacer-en-siigo");
    expect(terminoPorId("hacer-en-siigo")?.termino).toBe("Hacer en Siigo Nube");
    expect(CODIGO).toContain("Hacer en Siigo Nube");
  });

  it("Plan NP · NP7: «Notas crédito» y «Paneles» dicen qué hacer según la forma de pago", () => {
    const notas = PANTALLAS.find((p) => p.id === "notas")!;
    const pasos = notas.pasos.join(" ");
    expect(pasos).toMatch(/\*\*Factura a crédito\*\*.*\*\*Forma de pago sin confirmar\*\*.*Siigo Nube.*\*\*Ya la hice en Siigo\*\*/);
    expect(notas.terminos).toEqual(expect.arrayContaining(["factura-credito", "forma-sin-confirmar"]));
    // Decisión 3 (K-P4): nada sobre el recibo en la pestaña.
    expect([...notas.pasos, ...notas.fallas].join(" ")).not.toMatch(/recibo|abono/i);
    const revertidas = PANTALLAS.find((p) => p.id === "paneles")!.pasos.find((s) => s.includes("Facturas revertidas"))!;
    expect(revertidas).toMatch(/contado.*\*\*Historial\*\*.*Siigo Nube/);
    expect(notas.estado).toBe("aprobado");
  });

  it("Plan D · D7: los globos nuevos están aprobados y salen en la cola", () => {
    const cola = PANTALLAS.find((p) => p.id === "cola")!;
    for (const id of ["facturar-directo", "revisar-y-facturar"]) {
      expect(terminoPorId(id)?.estado, id).toBe("aprobado");
      expect(terminosVisibles(cola).map((t) => t.id)).toContain(id);
    }
    // Plan UX · UX3 (C-01, Y-03): «Facturar» abre el panel con la emisión directa apagada; «Revisar y facturar» abre el panel siempre.
    expect(terminoPorId("facturar-directo")?.globo).toBe("Si la fila cambia a **Sí, emitir $…**, emite al confirmar; Esc cancela. Si se abre el panel, revise y emita allí; si está gris, pulse la nota amarilla.");
    expect(terminoPorId("revisar-y-facturar")?.globo).toBe("Abre el panel para revisar y emitir.");
  });

  it("UX3 · C-01: la ayuda no da por hecho que Facturar siempre pide «Sí, emitir $…»", () => {
    const cola = PANTALLAS.find((p) => p.id === "cola")!;
    expect(DIA_RECEPCION[2]).toBe("Busque al cliente y pulse **Facturar** o **Revisar y facturar**, el que muestre la fila. Si la fila pide **Sí, emitir $…**, lea el cliente, el correo y el total y confirme. Si se abre el panel, revise y emita desde allí.");
    expect(cola.pasos[2]).toBe("Pulse **Facturar** (o **Revisar y facturar**, si es el único botón). Si la fila cambia a **Sí, emitir $…**, lea el cliente, el correo y el total y confirme: la factura sale sin abrir el panel. Si se abre el panel, revise y emita desde allí.");
    for (const s of [DIA_RECEPCION[2], ...cola.pasos, terminoPorId("facturar-directo")!.globo]) {
      expect(s).not.toMatch(/pulse \*\*Facturar\*\* y luego/);
      expect(s).not.toContain("Emite enseguida");
    }
    expect(cola.pasos[4]).toBe("**Revisar y facturar** abre el panel, esté lista o no. Si está gris, esa fila no se puede facturar ahora.");
  });

  it("un término «porRevisar» no sale en las listas de la pantalla", () => {
    const cola = PANTALLAS.find((p) => p.id === "cola")!;
    const oculto = GLOSARIO.map((t) => (t.id === "por-facturar" ? { ...t, estado: "porRevisar" as const } : t));
    expect(terminosVisibles(cola, oculto).map((t) => t.id)).not.toContain("por-facturar");
    expect(terminosVisibles(cola).map((t) => t.id)).toContain("por-facturar");
    expect(pendientesDeRevision(PANTALLAS, oculto)).toContain("termino:por-facturar");
  });

  it("textos de apoyo de la interfaz", () => {
    expect(TEXTO_EN_REVISION).toBe("Texto en revisión");
    expect(AYUDA_PENDIENTE).toBe("Ayuda pendiente");
  });
});

describe("ayuda · negritas", () => {
  it("trozosDeTexto parte y conserva; un ** suelto no pierde texto", () => {
    expect(trozosDeTexto("Pulse **Facturar** ya.")).toEqual([
      { texto: "Pulse ", negrita: false },
      { texto: "Facturar", negrita: true },
      { texto: " ya.", negrita: false },
    ]);
    expect(trozosDeTexto("a ** b")).toEqual([{ texto: "a ** b", negrita: false }]);
    expect(textoPlano("Pulse **Facturar**")).toBe("Pulse Facturar");
  });
});

export type { AyudaPantalla };
