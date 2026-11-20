import { describe, expect, it } from "vitest";
import {
  DocumentKeyError,
  assertEmittableKey,
  consultationKey,
  documentKeySchema,
  draftKey,
  draftKeySchema,
  isDraftKey,
  parseDocumentKey,
  queueRowKeySchema,
  rowKeyFromInvoice,
} from "@/mappers/documentKey";

const NUMBER = "11260012345";

describe("documentKeySchema (D-1: invoice_number de 11 dígitos)", () => {
  it("acepta exactamente 11 dígitos ASCII", () => {
    expect(documentKeySchema.parse(NUMBER)).toBe(NUMBER);
    expect(documentKeySchema.parse("00000000000")).toBe("00000000000");
  });

  it.each([
    ["id de consulta (5 dígitos)", "17219"],
    ["id de consulta (6 dígitos)", "172190"],
    ["10 dígitos", "1126001234"],
    ["12 dígitos", "112600123456"],
    ["espacios en los bordes", ` ${NUMBER} `],
    ["prefijo", `FV${NUMBER}`],
    ["guion", "1126-0012345"],
    ["dígitos de ancho completo", "１１２６００１２３４５"],
    ["dígitos árabe-índicos", "١١٢٦٠٠١٢٣٤٥"],
    ["vacío", ""],
    ["borrador", "borrador-901"],
  ])("rechaza %s", (_label, value) => {
    expect(documentKeySchema.safeParse(value).success).toBe(false);
  });

  it("rechaza lo que no es texto (un número pierde ceros a la izquierda)", () => {
    expect(documentKeySchema.safeParse(11260012345).success).toBe(false);
    expect(documentKeySchema.safeParse(null).success).toBe(false);
  });
});

describe("draftKey / draftKeySchema (borrador sin número)", () => {
  it("forma `borrador-<id de factura de Provet>`", () => {
    expect(draftKey("901")).toBe("borrador-901");
    expect(draftKey(901)).toBe("borrador-901");
    expect(draftKeySchema.parse("borrador-901")).toBe("borrador-901");
  });

  it.each([["0"], ["-1"], ["abc"], [""], ["9 01"], ["1.5"], ["017"]])("rechaza id inválido %j", (id) => {
    expect(() => draftKey(id)).toThrow(DocumentKeyError);
  });

  it("rechaza claves de borrador mal formadas", () => {
    for (const v of ["borrador-", "borrador-0", "Borrador-901", "borrador-901 ", "borrador-abc", "901"]) {
      expect(draftKeySchema.safeParse(v).success).toBe(false);
    }
  });

  it("isDraftKey distingue borrador de número", () => {
    expect(isDraftKey("borrador-901")).toBe(true);
    expect(isDraftKey(NUMBER)).toBe(false);
    expect(isDraftKey("17219")).toBe(false);
  });
});

describe("queueRowKeySchema", () => {
  it("acepta número o borrador, nada más", () => {
    expect(queueRowKeySchema.parse(NUMBER)).toBe(NUMBER);
    expect(queueRowKeySchema.parse("borrador-901")).toBe("borrador-901");
    expect(queueRowKeySchema.safeParse("17219").success).toBe(false);
  });
});

describe("parseDocumentKey (falla en voz alta)", () => {
  it("devuelve la clave válida", () => {
    expect(parseDocumentKey(NUMBER)).toBe(NUMBER);
  });

  it("lanza DocumentKeyError en español con un id de consulta", () => {
    expect(() => parseDocumentKey("17219")).toThrow(DocumentKeyError);
    expect(() => parseDocumentKey("17219")).toThrow(/número de factura/);
  });
});

describe("rowKeyFromInvoice", () => {
  it("Finalized con número ⇒ el número tal cual", () => {
    expect(rowKeyFromInvoice({ id: "901", status: "3", invoice_number: NUMBER })).toBe(NUMBER);
  });

  it("Finalized con espacios en el estado sigue siendo Finalized; el número no se recorta", () => {
    expect(rowKeyFromInvoice({ id: "901", status: " 3 ", invoice_number: NUMBER })).toBe(NUMBER);
    expect(() => rowKeyFromInvoice({ id: "901", status: "3", invoice_number: ` ${NUMBER}` })).toThrow(DocumentKeyError);
  });

  it("Finalized sin número ⇒ error (nunca cae a borrador ni al id de consulta)", () => {
    expect(() => rowKeyFromInvoice({ id: "901", status: "3", invoice_number: null })).toThrow(DocumentKeyError);
    expect(() => rowKeyFromInvoice({ id: "901", status: "3", invoice_number: "" })).toThrow(DocumentKeyError);
  });

  it("Finalized con número mal formado ⇒ error", () => {
    expect(() => rowKeyFromInvoice({ id: "901", status: "3", invoice_number: "17219" })).toThrow(DocumentKeyError);
  });

  it("Borrador (0) ⇒ `borrador-<id>`, aunque traiga número", () => {
    expect(rowKeyFromInvoice({ id: "901", status: "0", invoice_number: null })).toBe("borrador-901");
    expect(rowKeyFromInvoice({ id: "901", status: "0", invoice_number: NUMBER })).toBe("borrador-901");
  });

  it.each([["1"], ["2"], ["4"], ["99"], [""], ["x"]])("estado %j ⇒ error (no tiene clave de cola)", (status) => {
    expect(() => rowKeyFromInvoice({ id: "901", status, invoice_number: NUMBER })).toThrow(DocumentKeyError);
  });
});

describe("consultationKey (V2.2: consulta sin factura en Provet)", () => {
  it("forma `consulta-<id de consulta>`, solo para mostrarse", () => {
    expect(consultationKey("17219")).toBe("consulta-17219");
    expect(consultationKey(17219)).toBe("consulta-17219");
    expect(queueRowKeySchema.safeParse("consulta-17219").success).toBe(true);
  });

  it.each([[""], ["0"], ["017219"], ["C-1"], [" 17219"], ["17219 "]])("rechaza id %j", (id) => {
    expect(() => consultationKey(id)).toThrow(DocumentKeyError);
  });

  it("nunca pasa a claims ni emisión", () => {
    expect(() => assertEmittableKey("consulta-17219")).toThrow(DocumentKeyError);
    expect(() => assertEmittableKey("consulta-17219")).toThrow(/consulta sin factura/);
  });
});

describe("assertEmittableKey (un borrador nunca llega a claims)", () => {
  it("deja pasar un número de factura", () => {
    expect(assertEmittableKey(NUMBER)).toBe(NUMBER);
  });

  it("rechaza borrador e id de consulta", () => {
    expect(() => assertEmittableKey("borrador-901")).toThrow(DocumentKeyError);
    expect(() => assertEmittableKey("borrador-901")).toThrow(/borrador/);
    expect(() => assertEmittableKey("17219")).toThrow(DocumentKeyError);
  });
});
