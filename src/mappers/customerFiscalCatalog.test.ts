import { describe, expect, it } from "vitest";
import {
  DEFAULT_FISCAL_RESPONSIBILITY,
  FISCAL_CITIES,
  FISCAL_RESPONSIBILITIES,
  findCityByKey,
  matchProvetCity,
} from "./customerFiscalCatalog";
import { catalogMappingSchema } from "./catalogMapping";

describe("closed city list", () => {
  it.each(FISCAL_CITIES)("$key has well-formed DIVIPOLA codes", (c) => {
    expect(c.countryCode).toBe("Co");
    expect(c.stateCode).toMatch(/^\d{2}$/);
    expect(c.cityCode).toMatch(/^\d{5}$/);
    expect(c.cityCode.startsWith(c.stateCode)).toBe(true);
  });

  it("has unique keys and Barranquilla = 08/08001", () => {
    expect(new Set(FISCAL_CITIES.map((c) => c.key)).size).toBe(FISCAL_CITIES.length);
    expect(findCityByKey("barranquilla")).toMatchObject({ stateCode: "08", cityCode: "08001" });
    expect(findCityByKey("nope")).toBeNull();
    expect(findCityByKey(null)).toBeNull();
  });
});

describe("fiscal responsibilities", () => {
  it("are the 5 documented codes and the default is one of them", () => {
    expect(FISCAL_RESPONSIBILITIES.map((r) => r.code)).toEqual(["R-99-PN", "O-13", "O-15", "O-23", "O-47"]);
    expect(FISCAL_RESPONSIBILITIES.some((r) => r.code === DEFAULT_FISCAL_RESPONSIBILITY)).toBe(true);
  });
});

describe("matchProvetCity — exact after normalizing, never by similarity", () => {
  it.each([
    ["Barranquilla", "barranquilla"],
    ["  BARRANQUILLA ", "barranquilla"],
    ["Bogotá", "bogota"],
    ["Bogotá D.C.", "bogota"],
    ["bogota", "bogota"],
    ["MEDELLÍN", "medellin"],
  ])("%s → %s", (input, key) => {
    expect(matchProvetCity(input)?.key).toBe(key);
  });

  it.each(["B/quilla", "Barranquila", "Cali", "", "   ", null, undefined])("%s → no match", (input) => {
    expect(matchProvetCity(input)).toBeNull();
  });
});

describe("catalogMappingSchema — defaults", () => {
  const base = { items: [], payments: [], version: 0, updatedAt: "x" };
  it("old mappings without the fields still load", () => {
    expect(catalogMappingSchema.parse(base).defaultCity ?? null).toBeNull();
  });
  it("accepts list values and rejects anything else", () => {
    expect(catalogMappingSchema.safeParse({ ...base, defaultCity: "bogota", defaultFiscalResponsibility: "O-13" }).success).toBe(true);
    expect(catalogMappingSchema.safeParse({ ...base, defaultCity: "Bogotá" }).success).toBe(false);
    expect(catalogMappingSchema.safeParse({ ...base, defaultFiscalResponsibility: "O-99" }).success).toBe(false);
  });
});
