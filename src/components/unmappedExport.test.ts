import { describe, expect, it } from "vitest";
import { buildItemMappingRows } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";
import {
  buildUnmappedExportRows,
  csvCell,
  provetTypeLabel,
  unmappedBreakdown,
  unmappedBreakdownText,
  unmappedCsv,
  unmappedCsvFilename,
} from "./unmappedExport";

const products = [
  { id: "A", code: "K1", name: "Ketamina 50 ml" },
  { id: "B", code: "V1", name: "Vacuna rabia" },
  { id: "C", code: "V2", name: "Vacuna triple felina" },
] as SiigoProduct[];

const rows = buildItemMappingRows(
  [
    { code: "1", itemCode: "K1", name: "Ketamina", typeCode: 2, archived: false, hidden: false },
    { code: "2", itemCode: "VR", name: "Vacuna rabia canina", typeCode: 1, archived: true, hidden: false },
    { code: "3", name: "Consulta; \"urgente\"", typeCode: 9, archived: null, hidden: true },
    { code: "4", name: "Sin par", typeCode: null },
  ],
  products,
  [{ provetCode: "1", siigoProductId: "A" }],
);

describe("buildUnmappedExportRows", () => {
  const out = buildUnmappedExportRows(rows, products);

  it("solo las filas sin producto", () => {
    expect(out.map((r) => r.provetId)).toEqual(["2", "3", "4"]);
  });

  it("tipo por type_code; fuera del enum se muestra el código; null es «sin dato»", () => {
    expect(out.map((r) => r.type)).toEqual(["procedimiento", "otro (código 9)", "sin dato"]);
    expect([1, 2, 3, 4, 5, 6].map(provetTypeLabel)).toEqual([
      "procedimiento", "medicamento", "insumo", "alimento", "análisis de laboratorio", "panel de análisis",
    ]);
  });

  it("archivado/oculto null es «sin dato», no «no»", () => {
    expect(out[1]).toMatchObject({ archived: "sin dato", hidden: "sí" });
    expect(out[0]).toMatchObject({ archived: "sí", hidden: "no" });
    expect(out[2]).toMatchObject({ archived: "sin dato", hidden: "sin dato" });
  });

  it("mejor coincidencia con su parecido; vacía si no comparte ninguna palabra", () => {
    expect(out[0]).toMatchObject({ bestSiigoCode: "V1", bestSiigoName: "Vacuna rabia", similarity: 67 });
    expect(out[2]).toMatchObject({ bestSiigoCode: "", bestSiigoName: "", similarity: 0 });
  });

  it("código de Provet ausente sale vacío", () => {
    expect(out[1].provetItemCode).toBe("");
  });
});

describe("unmappedCsv", () => {
  const csv = unmappedCsv(buildUnmappedExportRows(rows, products));

  it("UTF-8 con BOM, «;» y CRLF", () => {
    expect(csv.startsWith("﻿ID Provet (clave del mapeo);Código Provet;Nombre;Tipo Provet;")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(5); // cabecera + 3 filas + final vacío
  });

  it("escapa «;» y comillas en el nombre", () => {
    expect(csv).toContain('\r\n3;;"Consulta; ""urgente""";otro (código 9);sin dato;sí;;;0\r\n');
  });

  it("fila normal sin comillas", () => {
    expect(csv).toContain("\r\n2;VR;Vacuna rabia canina;procedimiento;sí;no;V1;Vacuna rabia;67\r\n");
  });

  it("neutraliza textos que Excel tomaría por fórmula", () => {
    expect(csvCell("=SUMA(A1)")).toBe("'=SUMA(A1)");
    expect(csvCell("-10 % dto.")).toBe("'-10 % dto.");
    expect(csvCell("+;x")).toBe("\"'+;x\"");
    expect(csvCell(0)).toBe("0");
  });

  it("escapa saltos de línea", () => {
    expect(csvCell("a\nb")).toBe('"a\nb"');
  });
});

describe("unmappedBreakdown", () => {
  it("cuenta por tipo y archivados/ocultos sin duplicar", () => {
    const b = unmappedBreakdown(rows);
    expect(b.total).toBe(3);
    expect(b.byType).toEqual([
      { type: "procedimiento", count: 1 },
      { type: "otro (código 9)", count: 1 },
      { type: "sin dato", count: 1 },
    ]);
    expect(b).toMatchObject({ archived: 1, hidden: 1, archivedOrHidden: 2 });
    expect(unmappedBreakdownText(b)).toContain("Archivados: 1 · ocultos en consultas: 1 (2 en total");
  });

  it("ordena por cantidad", () => {
    const many = buildItemMappingRows(
      [{ code: "a", name: "x", typeCode: 3 }, { code: "b", name: "y", typeCode: 2 }, { code: "c", name: "z", typeCode: 2 }],
      [],
      [],
    );
    expect(unmappedBreakdown(many).byType[0]).toEqual({ type: "medicamento", count: 2 });
  });
});

it("nombre de archivo con la fecha local", () => {
  expect(unmappedCsvFilename(new Date(2026, 9, 5))).toBe("provet-sin-producto-siigo-2026-10-05.csv");
});
