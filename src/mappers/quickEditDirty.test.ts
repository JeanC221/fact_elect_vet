import { describe, expect, it } from "vitest";
import { differsFromProvet } from "@/mappers/quickEditDirty";
import type { QuickEditFormValues } from "@/mappers/consultationQueue";

const provet: QuickEditFormValues = {
  name: "Ana", identificationType: "CC", identificationNumber: "123", email: "a@b.co", phone: "", paymentMethod: "Efectivo", paidAmount: 1000,
  netConfirmed: false, address: "", cityKey: "", fiscalResponsibility: "R-99-PN",
} as QuickEditFormValues;

describe("UX2 · F-05 — ¿el formulario difiere del de Provet?", () => {
  it("igual al de Provet ⇒ no", () => expect(differsFromProvet({ ...provet }, provet)).toBe(false));
  it.each([
    ["documento", { identificationNumber: "1234" }],
    ["correo", { email: "otro@b.co" }],
    ["dirección", { address: "Cra 1" }],
    ["valor pagado", { paidAmount: 900 }],
    ["casilla del neto", { netConfirmed: true }],
  ])("cambió %s ⇒ sí", (_, patch) => expect(differsFromProvet({ ...provet, ...patch } as QuickEditFormValues, provet)).toBe(true));
  it("un campo que Provet no trae y el formulario sí ⇒ sí", () => expect(differsFromProvet({ ...provet, firstName: "Ana" }, provet)).toBe(true));
});
