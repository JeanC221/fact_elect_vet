import { describe, expect, it } from "vitest";
import {
  documentNumberLabel,
  documentRefText,
  documentRefTitle,
  matchesDocumentSearch,
  normalizeSearchNumber,
} from "@/mappers/documentNumberView";

const NUM = "11260004512";

describe("documentNumberLabel — lo que se muestra donde antes salía «#id» (Plan V, V2.5)", () => {
  it("un número de factura de Provet se muestra tal cual, sin «#»", () => {
    expect(documentNumberLabel(NUM)).toBe(NUM);
  });
  it("un borrador no tiene número: lo dice y conserva el id de Provet", () => {
    expect(documentNumberLabel("borrador-4981")).toBe("Borrador 4981");
  });
  it("una consulta sin factura finalizada lo dice con su id", () => {
    expect(documentNumberLabel("consulta-48230")).toBe("Consulta 48230 · sin factura");
  });
  it("un id de consulta suelto (fila o evento anterior a V2.2) no se hace pasar por número", () => {
    expect(documentNumberLabel("48230")).toBe("48230");
  });
});

describe("documentRefText — frase de los mensajes: «factura 112600…» en vez de «consulta #…»", () => {
  it("número de 11 dígitos ⇒ «factura <número>»", () => {
    expect(documentRefText(NUM)).toBe(`factura ${NUM}`);
  });
  it("borrador ⇒ «borrador 4981 de Provet»", () => {
    expect(documentRefText("borrador-4981")).toBe("borrador 4981 de Provet");
  });
  it("consulta sin factura ⇒ «consulta 48230 (sin factura finalizada)»", () => {
    expect(documentRefText("consulta-48230")).toBe("consulta 48230 (sin factura finalizada)");
  });
  it("registro anterior (id de consulta) conserva «consulta #id»", () => {
    expect(documentRefText("48230")).toBe("consulta #48230");
  });
});

describe("búsqueda por número", () => {
  const row = { id: NUM, clientName: "Andrea Ruiz Pardo", clientDoc: "52.874.110", patientName: "Luna" };
  it("normaliza «#», espacios, puntos y guiones del texto pegado", () => {
    expect(normalizeSearchNumber(" #1126-0004 512 ")).toBe("11260004512");
  });
  it("el número completo y un tramo lo encuentran", () => {
    expect(matchesDocumentSearch(row, NUM)).toBe(true);
    expect(matchesDocumentSearch(row, "4512")).toBe(true);
    expect(matchesDocumentSearch(row, "#11260004512")).toBe(true);
  });
  it("otro número no lo encuentra", () => {
    expect(matchesDocumentSearch(row, "11260004599")).toBe(false);
  });
  it("sigue buscando por cliente, documento y paciente", () => {
    expect(matchesDocumentSearch(row, "andrea")).toBe(true);
    expect(matchesDocumentSearch(row, "52874110")).toBe(true);
    expect(matchesDocumentSearch(row, "luna")).toBe(true);
  });
  it("un texto sin dígitos no se vuelve cadena vacía que coincide con todo", () => {
    expect(matchesDocumentSearch(row, "zzz")).toBe(false);
    expect(matchesDocumentSearch(row, "---")).toBe(false);
  });
  it("una venta de mostrador (paciente vacío) no rompe la búsqueda", () => {
    expect(matchesDocumentSearch({ ...row, patientName: "" }, "4512")).toBe(true);
  });
});

describe("documentRefTitle (V2.6: cabecera de los paneles de administración)", () => {
  it("empieza con mayúscula y no lleva «#» en un número de factura", () => {
    expect(documentRefTitle("11260004512")).toBe("Factura 11260004512");
  });
  it("borrador y consulta sin factura dicen lo que son", () => {
    expect(documentRefTitle("borrador-8841")).toBe("Borrador 8841 de Provet");
    expect(documentRefTitle("consulta-48230")).toBe("Consulta 48230 (sin factura finalizada)");
  });
  it("un id anterior a V2.2 conserva «Consulta #id»", () => {
    expect(documentRefTitle("48230")).toBe("Consulta #48230");
  });
});
