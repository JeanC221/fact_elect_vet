import { describe, it, expect } from "vitest";
import { lookupSiigoCustomer, SiigoCustomerLookupError, customerLookupDocument } from "./siigoCustomerLookup";

describe("customerLookupDocument", () => {
  it("cédula tal cual, sin espacios", () => expect(customerLookupDocument(" 1012345600 ", false)).toBe("1012345600"));
  it("NIT con DV válido → base", () => expect(customerLookupDocument("900123456-8", true)).toBe("900123456"));
  it("NIT mal escrito → null (no se consulta)", () => expect(customerLookupDocument("abc", true)).toBeNull());
  it("vacío o consumidor final → null", () => {
    expect(customerLookupDocument("  ", false)).toBeNull();
    expect(customerLookupDocument("222222222222", false)).toBeNull();
  });
});

describe("lookupSiigoCustomer", () => {
  it("un solo GET de lectura con identification y branch_office=0", async () => {
    const paths: string[] = [];
    const out = await lookupSiigoCustomer("1012345600", async (p) => {
      paths.push(p);
      return { results: [{ name: ["Ana", "Pérez"] }] };
    });
    expect(paths).toEqual(["/v1/customers?identification=1012345600&branch_office=0"]);
    expect(out).toEqual({ kind: "one", name: "Ana Pérez", emails: [] });
  });

  it("0 resultados → none", async () => {
    expect(await lookupSiigoCustomer("1", async () => ({ results: [] }))).toEqual({ kind: "none" });
  });

  it("un fallo de lectura se propaga como SiigoCustomerLookupError, nunca como none", async () => {
    await expect(lookupSiigoCustomer("1", async () => { throw new Error("boom"); })).rejects.toBeInstanceOf(SiigoCustomerLookupError);
  });

  it("una respuesta ilegible también", async () => {
    await expect(lookupSiigoCustomer("1", async () => ({ nope: 1 }))).rejects.toBeInstanceOf(SiigoCustomerLookupError);
  });
});
