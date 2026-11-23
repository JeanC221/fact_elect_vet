import { describe, expect, it } from "vitest";
import { creditNoteLabel } from "@/mappers/creditNoteLabel";

/** El número que el personal ve en «Devoluciones» de Provet es `invoice_number` de la nota (medido: 212 de 212 con 11 dígitos, sin prefijo); `id` es la clave interna. */
describe("etiqueta de una devolución", () => {
  it("con número de Provet: «Devolución <número>», sin «#»", () => {
    expect(creditNoteLabel({ provetCreditNoteId: "18", creditNoteNumber: "11240000002" })).toBe("Devolución 11240000002");
  });
  it("sin número (borrador o dato ausente): se dice con claridad y se deja el id interno, nunca se hace pasar por número", () => {
    expect(creditNoteLabel({ provetCreditNoteId: "7731", creditNoteNumber: null })).toBe("Devolución sin número (Provet #7731)");
    expect(creditNoteLabel({ provetCreditNoteId: "7731" })).toBe("Devolución sin número (Provet #7731)");
    expect(creditNoteLabel({ provetCreditNoteId: "7731", creditNoteNumber: "  " })).toBe("Devolución sin número (Provet #7731)");
  });
});
