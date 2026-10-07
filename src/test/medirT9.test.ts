import { describe, expect, it } from "vitest";
import { describeCatalog, describeCustomer, describeProvetClients, parseArgs } from "../../scripts/medir-t9";

const PII = ["Maria Perez", "maria@example.com", "3001234567", "900123456", "Calle 12 #3-4", "Bogota", "CUFE-SECRETO"];

describe("medir-t9 (privacidad: solo estructura)", () => {
  it("el tercero no imprime ningún valor de muestra", () => {
    const text = describeCustomer(1, 9, 200, {
      results: [
        {
          id: "abc-uuid",
          identification: "900123456",
          check_digit: "1",
          id_type: { code: "31", name: "Maria Perez" },
          person_type: "Company",
          name: ["Maria Perez"],
          address: { address: "Calle 12 #3-4", city: { city_name: "Bogota", city_code: "11001" } },
          fiscal_responsibilities: [{ code: "R-99-PN" }],
          contacts: [{ email: "maria@example.com", telephone: { number: "3001234567" } }],
        },
      ],
    }).join("\n");
    for (const v of PII) expect(text).not.toContain(v);
    expect(text).toContain("contacts: 1 elemento(s)");
    expect(text).toContain("check_digit longitud: 1");
  });

  it("tercero inexistente se dice, sin valores", () => {
    expect(describeCustomer(2, 12, 200, { results: [] }).join("\n")).toContain("NO existe");
  });

  it("clientes de Provet: solo recuentos y customer_type enumerado", () => {
    const text = describeProvetClients(
      200,
      { count: 2, results: [
        { customer_type: 1, organization_name: "Vet SAS", city: "Bogota", street_address: "Calle 12 #3-4", id_number: "900123456", vat_number: "" },
        { customer_type: "texto raro con Maria Perez", organization_name: "", city: "", street_address: "", id_number: "x", vat_number: "" },
      ] },
      2,
    ).join("\n");
    for (const v of [...PII, "Vet SAS", "texto raro"]) expect(text).not.toContain(v);
    expect(text).toMatch(/count\s+number/);
    expect(text).toContain("1 → 1");
    expect(text).toContain("(string) → 1");
    expect(text).toMatch(/organization_name\s+con valor: 1\/2/);
  });

  it("catálogo: lista códigos pero ningún nombre; cities solo forma", () => {
    const body = { results: [{ code: "13", name: "Cédula de ciudadanía" }, { code: "31", name: "NIT" }], pagination: { total_results: 2 } };
    const ids = describeCatalog("/v1/id-types", 200, body, true).join("\n");
    expect(ids).toContain("Códigos (2): 13, 31");
    expect(ids).not.toContain("Cédula");
    const cities = describeCatalog("/v1/cities", 200, [{ city_code: "11001", city_name: "Bogota", state_code: "11" }], false).join("\n");
    expect(cities).not.toContain("Bogota");
    expect(cities).toContain("Departamento en el elemento: SÍ");
  });
});

describe("medir-t9 argumentos", () => {
  it("sin argumentos: error y 0 peticiones", () => {
    expect(() => parseArgs([])).toThrow(/ninguna medición/);
  });
  it("tope de terceros y ids inválidos", () => {
    expect(() => parseArgs(Array.from({ length: 6 }, (_, i) => `--customer=${i + 1000}`))).toThrow(/Máximo 5/);
    expect(() => parseArgs(["--customer=a b"])).toThrow(/alfanumérico/);
    expect(() => parseArgs(["--provet-client=abc"])).toThrow(/numérico/);
  });
  it("un tercero activa los catálogos; Provet solo no", () => {
    expect(parseArgs(["--customer=222222222222"])).toMatchObject({ catalogs: true, customers: ["222222222222"] });
    expect(parseArgs(["--provet-client=7"])).toMatchObject({ catalogs: false, provetClients: ["7"] });
  });
  it("un argumento desconocido no se hace eco del valor de --customer", () => {
    expect(() => parseArgs(["--customerx=900123456"])).toThrow(/valor omitido/);
  });
});
