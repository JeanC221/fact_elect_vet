import { describe, expect, it } from "vitest";
import {
  buildItemMappingRows,
  mergeCatalogWithQueueItems,
  preserveSavedCodes,
  reconcileMapping,
  setItemMapping,
  type CatalogItemRef,
} from "@/mappers/catalogMapping";
import { mockSiigoProducts, mockSiigoPaymentTypes } from "@/mocks/siigo";

/**
 * H-16 — el catálogo maestro de Provet como fuente del mapeo.
 *
 * Vive en su propio archivo, no dentro de `catalogMapping.test.ts`, porque lo
 * que prueba no es una función más: es el cambio de FUENTE, y el defecto que
 * ese cambio elimina. Mezclado con el resto se leería como un caso de borde.
 *
 * Diseño completo en `docs/DISENO_H16_CATALOGO.md`.
 */

const cat = (
  code: string,
  name: string,
  extra: Partial<CatalogItemRef> = {},
): CatalogItemRef => ({ code, name, archived: false, hidden: false, ...extra });

describe("mergeCatalogWithQueueItems (H-16)", () => {
  it("devuelve el catálogo completo aunque la cola esté vacía", () => {
    const merged = mergeCatalogWithQueueItems([cat("1", "Vacuna"), cat("2", "Consulta")], []);
    expect(merged.map((m) => m.code)).toEqual(["1", "2"]);
    expect(merged.every((m) => m.inCatalog)).toBe(true);
  });

  it("no duplica un ítem que está en el catálogo Y en la cola", () => {
    const merged = mergeCatalogWithQueueItems([cat("1", "Vacuna")], [{ code: "1", name: "Vacuna" }]);
    expect(merged).toHaveLength(1);
    expect(merged[0].inCatalog).toBe(true);
  });

  it("prefiere el nombre del catálogo sobre el de la cola cuando difieren", () => {
    // El de la cola es el texto congelado en la línea de factura; el del
    // catálogo es el actual. Para mapear interesa el actual.
    const merged = mergeCatalogWithQueueItems(
      [cat("1", "Vacuna Polivalente")],
      [{ code: "1", name: "Vacuna (nombre viejo)" }],
    );
    expect(merged[0].name).toBe("Vacuna Polivalente");
  });

  it("conserva los ROW- de la cola y los marca como fuera del catálogo", () => {
    const merged = mergeCatalogWithQueueItems(
      [cat("1", "Vacuna")],
      [{ code: "ROW-7", name: "Línea suelta" }],
    );
    const row = merged.find((m) => m.code === "ROW-7");
    expect(row).toBeDefined();
    expect(row!.inCatalog).toBe(false);
  });

  it("ordena: activos, luego archivados u ocultos, luego los que no están en el catálogo", () => {
    const merged = mergeCatalogWithQueueItems(
      [
        cat("10", "Archivado", { archived: true }),
        cat("11", "Activo"),
        cat("12", "Oculto", { hidden: true }),
      ],
      [{ code: "ROW-1", name: "Suelto" }],
    );
    expect(merged.map((m) => m.code)).toEqual(["11", "10", "12", "ROW-1"]);
  });

  it("un ítem archivado sigue estando presente — no se filtra", () => {
    // Decisión de diseño §5: filtrarlo dejaría una factura histórica sin forma
    // de mapearse desde la interfaz.
    const merged = mergeCatalogWithQueueItems([cat("9", "Viejo", { archived: true })], []);
    expect(merged.map((m) => m.code)).toContain("9");
  });
});

describe("reconcileMapping con el catálogo como fuente (H-16)", () => {
  /**
   * EL defecto que H-16 elimina. `reconcileMapping` descarta todo mapeo cuya
   * clave no esté en `provetItems`; con la cola como fuente, un ítem que
   * simplemente no se facturó dentro de la ventana parece "eliminado" y pierde
   * su mapeo sin avisar.
   */
  const guardado = {
    items: [{ provetCode: "42", siigoProductId: mockSiigoProducts[0].id }],
    payments: [],
    version: 3,
    updatedAt: "2026-01-01T00:00:00.000Z",
    documentTypeId: null,
    creditNoteDocumentTypeId: null,
    sellerId: null,
  };

  it("PIERDE el mapeo cuando la fuente es solo la cola y el ítem quedó fuera de la ventana", () => {
    // Documenta el comportamiento VIEJO, para que el contraste de abajo se lea
    // como lo que es. Si algún día esto falla, el defecto se arregló por otra
    // vía y esta prueba sobra.
    const soloCola = [{ code: "99", name: "Otro" }];
    const r = reconcileMapping(guardado, soloCola, mockSiigoProducts, [], mockSiigoPaymentTypes);
    expect(r.items.map((m) => m.provetCode)).not.toContain("42");
  });

  it("CONSERVA el mapeo cuando la fuente es el catálogo, aunque no se haya facturado", () => {
    const desdeCatalogo = mergeCatalogWithQueueItems([cat("42", "Vacuna estacional")], []);
    const r = reconcileMapping(guardado, desdeCatalogo, mockSiigoProducts, [], mockSiigoPaymentTypes);
    const fila = r.items.find((m) => m.provetCode === "42");
    expect(fila).toBeDefined();
    expect(fila!.siigoProductId).toBe(mockSiigoProducts[0].id);
  });
});

describe("preserveSavedCodes — el catálogo no respondió (H-16)", () => {
  /**
   * Si `/api/provet-catalog` falla, la pantalla cae a los ítems de la cola. Sin
   * esto, `reconcileMapping` volvería a borrar los mapeos de ítems no facturados
   * dentro de la ventana — el mismo defecto, reabierto por la puerta del error.
   */
  const guardados = [
    { provetCode: "42", siigoProductId: "PROD-001" },
    { provetCode: "7", siigoProductId: null },
  ];

  it("añade los códigos guardados que la fuente degradada no trae", () => {
    const r = preserveSavedCodes([{ code: "7", name: "En cola", archived: null, hidden: null, inCatalog: true }], guardados);
    expect(r.map((m) => m.code)).toEqual(["7", "42"]);
  });

  it("no inventa un nombre: dice que no hay dato", () => {
    const [, preservado] = preserveSavedCodes(
      [{ code: "7", name: "En cola", archived: null, hidden: null, inCatalog: true }],
      guardados,
    );
    expect(preservado.name).toContain("42");
    expect(preservado.name.toLowerCase()).toContain("sin datos");
  });

  it("no marca el preservado como fuera del catálogo: no se sabe", () => {
    const r = preserveSavedCodes([], guardados);
    expect(r.every((m) => m.inCatalog && m.archived === null && m.hidden === null)).toBe(true);
  });

  it("el mapeo sobrevive a reconcileMapping", () => {
    const mapping = { items: guardados, payments: [], version: 1, updatedAt: "x", documentTypeId: null, creditNoteDocumentTypeId: null, sellerId: null };
    const fuente = preserveSavedCodes([], guardados);
    const r = reconcileMapping(mapping, fuente, [{ ...mockSiigoProducts[0], id: "PROD-001" }], [], mockSiigoPaymentTypes);
    expect(r.items.find((m) => m.provetCode === "42")?.siigoProductId).toBe("PROD-001");
  });
});

describe("setItemMapping — elegir un producto nunca es un no-op (H-16)", () => {
  /**
   * El handler viejo hacía `items.map(m => m.provetCode === code ? … : m)`: si
   * el código no estaba en el mapeo guardado, la elección se perdía sin aviso.
   * Con la cola eran pocos ítems; con los 176 del catálogo sería lo normal.
   */
  const base = [{ provetCode: "1", siigoProductId: "A" }];

  it("actualiza un código existente", () => {
    expect(setItemMapping(base, "1", "B")).toEqual([{ provetCode: "1", siigoProductId: "B" }]);
  });

  it("AÑADE un código que el mapeo guardado no tenía", () => {
    expect(setItemMapping(base, "176", "C")).toEqual([
      { provetCode: "1", siigoProductId: "A" },
      { provetCode: "176", siigoProductId: "C" },
    ]);
  });

  it("desmapear un código ausente no añade basura", () => {
    expect(setItemMapping(base, "9", null)).toEqual(base);
  });

  it("no muta la entrada", () => {
    const copia = JSON.parse(JSON.stringify(base));
    setItemMapping(base, "1", "Z");
    expect(base).toEqual(copia);
  });
});

describe("buildItemMappingRows propaga los distintivos (H-16)", () => {
  it("traslada archived/hidden/inCatalog a la fila", () => {
    const filas = buildItemMappingRows(
      [
        { code: "1", name: "Activo", archived: false, hidden: false, inCatalog: true },
        { code: "2", name: "Archivado", archived: true, hidden: false, inCatalog: true },
        { code: "ROW-3", name: "Suelto", archived: null, hidden: null, inCatalog: false },
      ],
      mockSiigoProducts,
      [],
    );
    expect(filas[0]).toMatchObject({ archived: false, hidden: false, inCatalog: true });
    expect(filas[1]).toMatchObject({ archived: true, inCatalog: true });
    expect(filas[2]).toMatchObject({ archived: null, hidden: null, inCatalog: false });
  });

  it("sin información de catálogo asume inCatalog=true y distintivos nulos", () => {
    // Ausencia de dato no es prueba de ausencia: marcar todo como "fuera del
    // catálogo" sería una afirmación falsa. Null dice "no lo sé", que es la
    // verdad, y la interfaz no pinta distintivo.
    const filas = buildItemMappingRows([{ code: "1", name: "X" }], mockSiigoProducts, []);
    expect(filas[0]).toMatchObject({ archived: null, hidden: null, inCatalog: true });
  });
});
