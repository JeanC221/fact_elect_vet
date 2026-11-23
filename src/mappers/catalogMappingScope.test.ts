import { describe, it, expect } from "vitest";
import { mappingChangesOutsideItems, mapperScopeMessage, withServerScope } from "./catalogMappingScope";
import type { CatalogMapping } from "./catalogMapping";

const saved: CatalogMapping = {
  items: [{ provetCode: "A", siigoProductId: "P1" }],
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10 }, { provetMethod: "Tarjeta", siigoPaymentTypeId: 11 }],
  version: 4,
  updatedAt: "2026-11-20T00:00:00.000Z",
  documentTypeId: 2372,
  creditNoteDocumentTypeId: 2379,
  sellerId: 62,
  defaultCity: "barranquilla",
  defaultFiscalResponsibility: "R-99-PN",
  invoicePaymentMode: "contado",
  creditPaymentTypeId: null,
  directEmissionEnabled: false,
};

describe("mappingChangesOutsideItems — lo único que el rol de mapeo puede cambiar son los ítems", () => {
  it("cambiar solo ítems (otros, más, menos) no toca nada fuera de ellos", () => {
    expect(mappingChangesOutsideItems({ ...saved, items: [{ provetCode: "B", siigoProductId: "P2" }] }, saved)).toEqual([]);
    expect(mappingChangesOutsideItems({ ...saved, items: [] }, saved)).toEqual([]);
  });

  it("la versión y la fecha no cuentan: las decide el servidor", () => {
    expect(mappingChangesOutsideItems({ ...saved, version: 99, updatedAt: "2030-01-01T00:00:00.000Z" }, saved)).toEqual([]);
  });

  it("las formas de pago iguales en otro orden no son un cambio; una distinta sí", () => {
    expect(mappingChangesOutsideItems({ ...saved, payments: [...saved.payments].reverse() }, saved)).toEqual([]);
    expect(mappingChangesOutsideItems({ ...saved, payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 99 }, saved.payments[1]] }, saved)).toEqual(["formas de pago"]);
    expect(mappingChangesOutsideItems({ ...saved, payments: [saved.payments[0]] }, saved)).toEqual(["formas de pago"]);
  });

  it.each([
    ["documentTypeId", 1, "comprobante de factura"],
    ["creditNoteDocumentTypeId", 1, "comprobante de nota crédito"],
    ["sellerId", 1, "vendedor"],
    ["defaultCity", "bogota", "ciudad por defecto"],
    ["defaultFiscalResponsibility", "O-13", "responsabilidad fiscal del cliente nuevo"],
    ["directEmissionEnabled", true, "«Facturar directo»"],
  ] as const)("cambiar %s se nombra en español", (field, value, label) => {
    expect(mappingChangesOutsideItems({ ...saved, [field]: value } as CatalogMapping, saved)).toEqual([label]);
  });

  it("quitar la ciudad o la responsabilidad (ausente ⇒ el UPDATE escribe NULL) es un cambio", () => {
    const { defaultCity: _c, defaultFiscalResponsibility: _f, ...without } = saved;
    expect(mappingChangesOutsideItems(without as CatalogMapping, saved)).toEqual(["ciudad por defecto", "responsabilidad fiscal del cliente nuevo"]);
  });

  it("ausente en el cuerpo = conserva lo guardado (modo y «Facturar directo»), no es un cambio", () => {
    const { invoicePaymentMode: _m, creditPaymentTypeId: _t, directEmissionEnabled: _d, ...without } = saved;
    expect(mappingChangesOutsideItems(without as CatalogMapping, saved)).toEqual([]);
  });

  it("el modo contado/crédito y su forma de pago: cambiar a crédito, o el id estando en crédito, es un cambio", () => {
    expect(mappingChangesOutsideItems({ ...saved, invoicePaymentMode: "credito", creditPaymentTypeId: 7001 }, saved)).toEqual(["modo contado/crédito"]);
    const credit = { ...saved, invoicePaymentMode: "credito" as const, creditPaymentTypeId: 7001 };
    expect(mappingChangesOutsideItems({ ...credit, creditPaymentTypeId: 7002 }, credit)).toEqual(["forma de pago a crédito"]);
    expect(mappingChangesOutsideItems({ ...credit, items: [] }, credit)).toEqual([]);
  });

  it("varios cambios salen todos, en un orden fijo", () => {
    expect(mappingChangesOutsideItems({ ...saved, sellerId: 1, documentTypeId: 1 }, saved)).toEqual(["comprobante de factura", "vendedor"]);
  });
});

describe("mapperScopeMessage", () => {
  it("dice qué se intentó cambiar y que no se guardó nada", () => {
    expect(mapperScopeMessage(["vendedor", "comprobante de factura"])).toBe(
      "Su cuenta solo puede cambiar los ítems del catálogo. Se intentó cambiar: vendedor, comprobante de factura. No se guardó nada.",
    );
  });
});

describe("withServerScope — el mapper guarda sus ítems sobre lo que el servidor confirmó", () => {
  it("toma los ítems y la versión de la pantalla y todo lo demás del servidor, aunque la pantalla lo haya reconciliado distinto", () => {
    const screen: CatalogMapping = { ...saved, items: [{ provetCode: "Z", siigoProductId: "P9" }], version: 4, sellerId: null, payments: [], documentTypeId: null, defaultCity: null };
    const out = withServerScope(screen, saved);
    expect(out.items).toEqual(screen.items);
    expect(out.version).toBe(4);
    expect(mappingChangesOutsideItems(out, saved)).toEqual([]);
    expect(out).toMatchObject({ sellerId: 62, documentTypeId: 2372, defaultCity: "barranquilla", payments: saved.payments, directEmissionEnabled: false });
  });

  it("lo que el servidor no tiene (opcionales ausentes) queda ausente, no inventado", () => {
    const { defaultCity: _c, invoicePaymentMode: _m, ...serverWithout } = saved;
    const out = withServerScope({ ...saved, defaultCity: "bogota" }, serverWithout as CatalogMapping);
    expect(out.defaultCity).toBeUndefined();
    expect(out.invoicePaymentMode).toBeUndefined();
  });
});
