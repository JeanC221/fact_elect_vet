import { describe, expect, it } from "vitest";
import { guessIdentificationType } from "@/mappers/identificationGuess";
import { identificationSchema } from "@/schemas/provet";

describe("guessIdentificationType (Plan O · O12): sugerencia por la forma del número", () => {
  it.each([
    ["PPT5201128", "PPT"],
    ["ppt5201128", "PPT"],
    [" PPT123 ", "PPT"],
    ["PEP987654", "PEP"],
    ["901496663-1", "NIT"],
    ["900123456-8", "NIT"],
  ])("%s ⇒ %s (cuando Provet lo deja como persona)", (number, type) => {
    expect(guessIdentificationType(number, "CC")).toBe(type);
  });

  it.each(["1234567890", "1001855072", "", "   ", "PPT", "PEP", "ABC123", "12345-6", "901496663-9", "9014966631"])("%j se queda como estaba (CC)", (number) => {
    expect(guessIdentificationType(number, "CC")).toBe("CC");
  });

  it("solo corrige la sugerencia CC: lo que ya no es CC (empresa/NIT) no se toca", () => {
    expect(guessIdentificationType("PPT5201128", "NIT")).toBe("NIT");
    expect(guessIdentificationType("901496663-1", "NIT")).toBe("NIT");
  });

  it("lo sugerido pasa el esquema estricto con el mismo número (la fila queda facturable sin tocar nada)", () => {
    for (const number of ["PPT5201128", "PEP987654", "901496663-1"]) {
      expect(identificationSchema.safeParse({ type: guessIdentificationType(number, "CC"), number }).success).toBe(true);
    }
  });
});
