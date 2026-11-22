import { describe, it, expect } from "vitest";
import {
  customerDifferences,
  customerNoticeView,
  parseSiigoCustomerListing,
  SiigoCustomerUnreadableError,
} from "./siigoCustomerNotice";

describe("parseSiigoCustomerListing (V4.3)", () => {
  it("0 resultados → none", () => {
    expect(parseSiigoCustomerListing({ results: [] })).toEqual({ kind: "none" });
  });

  it("nombre como lista de Siigo [nombres, apellidos] y correos de los contactos", () => {
    const body = { results: [{ identification: "1012345600", name: ["Ana María", "Pérez"], contacts: [{ email: "Ana@Mail.com" }, { first_name: "x" }], extra: 1 }] };
    expect(parseSiigoCustomerListing(body)).toEqual({ kind: "one", name: "Ana María Pérez", emails: ["ana@mail.com"] });
  });

  it("nombre como texto, sin contactos", () => {
    expect(parseSiigoCustomerListing({ results: [{ name: "Clínica Vet SAS" }] })).toEqual({ kind: "one", name: "Clínica Vet SAS", emails: [] });
  });

  it.each([
    ["sin results", {}],
    ["no es objeto", null],
    ["dos terceros: no se sabe cuál", { results: [{ name: "A" }, { name: "B" }] }],
    ["sin nombre", { results: [{ identification: "1" }] }],
    ["nombre vacío", { results: [{ name: ["", " "] }] }],
    ["nombre de otro tipo", { results: [{ name: 5 }] }],
  ])("%s → falla en voz alta, nunca «no existe»", (_t, body) => {
    expect(() => parseSiigoCustomerListing(body)).toThrow(SiigoCustomerUnreadableError);
  });
});

describe("customerDifferences", () => {
  const siigo = { kind: "one" as const, name: "Ana María Pérez", emails: ["ana@mail.com"] };

  it("mismo nombre sin importar tildes, mayúsculas ni orden → sin diferencias", () => {
    expect(customerDifferences({ name: "PEREZ ana maria", email: "ANA@mail.com" }, siigo)).toEqual([]);
  });

  it("un nombre contenido en el otro (falta un segundo nombre) → sin diferencias", () => {
    const sara = { kind: "one" as const, name: "Medina Cordero Sara Daniela", emails: ["s@mail.com"] };
    expect(customerDifferences({ name: "SARA MEDINA CORDERO", email: "s@mail.com" }, sara)).toEqual([]);
    expect(customerDifferences({ name: "Medina Cordero Sara Daniela", email: "s@mail.com" }, { ...sara, name: "Sara Medina" })).toEqual([]);
  });

  it.each([
    ["coma pegada a la palabra", "MEDINA CORDERO, SARA", "Sara Medina Cordero"],
    ["siglas con puntos", "Agropecuaria La Prueba S.A.S.", "AGROPECUARIA LA PRUEBA SAS"],
    ["Ltda con punto", "Veterinaria El Prado Ltda.", "Veterinaria El Prado LTDA"],
    ["guion entre nombres", "Maria-Jose Perez", "Maria Jose Perez"],
    ["inicial en vez del nombre", "Sara D. Medina", "Sara Daniela Medina"],
    ["inicial al otro lado", "Sara Daniela Medina", "Sara D Medina"],
  ])("%s → sin diferencias", (_t, typed, siigoName) => {
    expect(customerDifferences({ name: typed, email: "" }, { kind: "one", name: siigoName, emails: [] })).toEqual([]);
  });

  // Medición 2026-11-22 (60 terceros reales de Siigo): 12 de 13 «distintos» eran la misma persona con errores de digitación.
  it.each([
    ["una letra cambiada", "LUISA FERNANDA TORRES", "LUISSA FERNANDA TORRES"],
    ["una letra de más en el apellido", "SANDRA ROMERO", "SANDRA GROMERO"],
    ["dos letras de diferencia en una palabra larga", "KATTY ROJAS", "KATIE ROJAS"],
    ["falta un nombre y otra letra distinta", "PABLO RUIZ HENAO", "PABLO ANDRES RUIZ JENAO"],
    ["falta un nombre y plural en el apellido", "ELENA MARIA CARDENASS", "ELENA CARDENAS"],
    ["orden cambiado y una letra distinta", "MARIA ISABELLE CORREA", "ISABEL CORREA MARIA"],
  ])("tolera errores de digitación: %s → sin diferencias", (_t, typed, siigoName) => {
    expect(customerDifferences({ name: typed, email: "" }, { kind: "one", name: siigoName, emails: [] })).toEqual([]);
  });

  it.each([
    ["razón social distinta", "EPS SURA", "SEGUROS GENERALES SURAMERICANA SA"],
    ["nombre propio distinto", "JUAN PEREZ", "JAIME PEREZ"],
    ["apellido distinto", "ANA MARIA GOMEZ", "ANA MARIA RUEDA"],
    ["palabras cortas deben ser exactas", "LUZ MAR DIAZ", "LUZ MAS DIAZ"],
  ])("sigue marcando: %s", (_t, typed, siigoName) => {
    expect(customerDifferences({ name: typed, email: "" }, { kind: "one", name: siigoName, emails: [] })).toHaveLength(1);
  });

  // Medición 2026-11-22 (435 terceros reales): paréntesis de Provet y apellidos partidos/pegados.
  it.each([
    ["texto entre paréntesis en Provet", "DIANA PRADO LEAL (TIENDA DE MASCOTAS)", "DIANA CAROLINA PRADO LEAL"],
    ["apodo entre paréntesis", "LAURA SOTO RIOS (LALA)", "LAURA PATRICIA SOTO RIOS"],
    ["apellido partido en Provet y pegado en Siigo", "CAMILA TORRES SAN JUAN", "CAMILA ANDREA TORRES SANJUAN"],
    ["partícula pegada en Siigo", "LINA PEREZ DE ALBA", "LINA MARIA PEREZ DEALBA"],
    ["partícula partida en Siigo", "LINA MARIA PEREZ DEALBA", "LINA PEREZ DE ALBA"],
    ["De La Cruz sigue valiendo sin las partículas", "ANA MARIA DE LA CRUZ", "ANA MARIA CRUZ"],
  ])("%s → sin diferencias", (_t, typed, siigoName) => {
    expect(customerDifferences({ name: typed, email: "" }, { kind: "one", name: siigoName, emails: [] })).toEqual([]);
  });

  it.each([
    ["otra persona con el mismo documento", "MIGUEL ROA MARIN", "SARAY DAYANA FUENTES PAEZ"],
    ["persona vs empresa", "REFRIWORK INGENIERIA SAS", "ROBERSON BRUNO CEDENO"],
    ["un apellido igual no basta", "LUIS ANDRES TEJADA", "LUIS ANGEL TEJERA MOLINA"],
  ])("sigue marcando (documento equivocado probable): %s", (_t, typed, siigoName) => {
    expect(customerDifferences({ name: typed, email: "" }, { kind: "one", name: siigoName, emails: [] })).toHaveLength(1);
  });

  it("una inicial que no corresponde a ninguna palabra sigue marcando", () => {
    expect(customerDifferences({ name: "Sara X. Medina", email: "" }, { kind: "one", name: "Sara Daniela Medina", emails: [] })).toHaveLength(1);
  });

  it("una sola palabra en común no basta; apellido distinto sigue siendo diferencia", () => {
    expect(customerDifferences({ name: "Ana", email: "ana@mail.com" }, siigo)).toEqual([{ field: "name", typed: "Ana", siigo: "Ana María Pérez" }]);
    expect(customerDifferences({ name: "Ana María Gómez", email: "ana@mail.com" }, siigo)).toHaveLength(1);
  });

  it("nombre distinto", () => {
    expect(customerDifferences({ name: "Ana Gómez", email: "ana@mail.com" }, siigo)).toEqual([
      { field: "name", typed: "Ana Gómez", siigo: "Ana María Pérez" },
    ]);
  });

  it("correo distinto y correo escrito vacío no se compara", () => {
    expect(customerDifferences({ name: "Ana María Pérez", email: "otra@mail.com" }, siigo)).toEqual([
      { field: "email", typed: "otra@mail.com", siigo: "ana@mail.com" },
    ]);
    expect(customerDifferences({ name: "Ana María Pérez", email: "  " }, siigo)).toEqual([]);
  });

  it("Siigo sin correo y se escribió uno: diferencia con siigo null", () => {
    expect(customerDifferences({ name: "Ana María Pérez", email: "a@b.co" }, { kind: "one", name: "Ana María Pérez", emails: [] })).toEqual([
      { field: "email", typed: "a@b.co", siigo: null },
    ]);
  });
});

describe("customerNoticeView", () => {
  const typed = { name: "Ana Gómez", email: "ana@mail.com" };
  it("sin lectura o cargando → nada", () => {
    expect(customerNoticeView({ status: "idle" }, typed)).toBeNull();
    expect(customerNoticeView({ status: "loading" }, typed)).toBeNull();
  });
  it("no existe en Siigo → nada (Siigo lo crea con el cuerpo)", () => {
    expect(customerNoticeView({ status: "not_found" }, typed)).toBeNull();
  });
  it("existe y coincide → nada", () => {
    expect(customerNoticeView({ status: "found", name: "Ana Gómez", emails: ["ana@mail.com"] }, typed)).toBeNull();
  });
  it("existe y difiere → aviso en español que dice que Siigo ignora lo tecleado", () => {
    const v = customerNoticeView({ status: "found", name: "Ana María Pérez", emails: ["ana@mail.com"] }, typed);
    expect(v?.tone).toBe("warn");
    expect(v?.title).toMatch(/ya existe en Siigo/i);
    expect(v?.lines).toEqual(["Nombre: aquí «Ana Gómez»; en Siigo «Ana María Pérez»."]);
    expect(v?.footer).toMatch(/no se actualiza/i);
  });
  it("no se pudo leer → texto neutro «sin confirmar», nunca un valor inventado", () => {
    const v = customerNoticeView({ status: "unavailable" }, typed);
    expect(v?.tone).toBe("muted");
    expect(v?.title).toMatch(/sin confirmar/i);
  });
});
