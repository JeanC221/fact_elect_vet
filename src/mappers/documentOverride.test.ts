import { describe, it, expect } from "vitest";
import { applyDocumentOverride, restoreProvetDocument } from "./documentOverride";
import type { QuickEditFormValues } from "./consultationQueue";

const PROVET: QuickEditFormValues = {
  name: "MARIA PEREZ", personType: "Person", firstName: "MARIA", lastName: "PEREZ",
  identificationType: "CC", identificationNumber: "123456", email: "maria@x.co", phone: "3001112233",
  address: "CRA 1 # 2-3", cityKey: "bogota", fiscalResponsibility: "R-99-PN", paymentMethod: "Efectivo", paidAmount: 100, netConfirmed: false,
};

describe("documentOverride (CF2) — el lápiz ✎ del documento", () => {
  it("al cambiar el documento no queda el nombre, el correo ni la dirección de Provet con otro documento", () => {
    const out = applyDocumentOverride(PROVET, { identificationType: "NIT", identificationNumber: "900123456" });
    expect(out.identificationType).toBe("NIT");
    expect(out.identificationNumber).toBe("900123456");
    expect(out.name).toBe("");
    expect(out.firstName).toBe("");
    expect(out.lastName).toBe("");
    expect(out.email).toBe("");
    expect(out.address).toBe("");
  });

  it("conserva lo que no es del tercero: ciudad, responsabilidad fiscal, pago, total y teléfono", () => {
    const out = applyDocumentOverride(PROVET, { identificationType: "NIT", identificationNumber: "900123456" });
    expect(out).toMatchObject({ personType: "Person", cityKey: "bogota", fiscalResponsibility: "R-99-PN", paymentMethod: "Efectivo", paidAmount: 100, netConfirmed: false, phone: "3001112233" });
  });

  it("mismo documento (tras recortar espacios): el formulario no cambia, nada se vacía", () => {
    const form = { ...PROVET, email: "otro@x.co" };
    expect(applyDocumentOverride(form, { identificationType: "CC", identificationNumber: " 123456 " }, PROVET)).toBe(form);
  });

  it("no muta la entrada", () => {
    const copy = { ...PROVET };
    applyDocumentOverride(PROVET, { identificationType: "NIT", identificationNumber: "9" });
    expect(PROVET).toEqual(copy);
  });

  it("«Volver al de Provet» restaura la identidad de Provet y conserva lo tecleado en el pago", () => {
    const edited = { ...applyDocumentOverride(PROVET, { identificationType: "NIT", identificationNumber: "900" }), paymentMethod: "Tarjeta", netConfirmed: true };
    const back = restoreProvetDocument(edited, PROVET);
    expect(back).toMatchObject({ identificationType: "CC", identificationNumber: "123456", name: "MARIA PEREZ", firstName: "MARIA", lastName: "PEREZ", email: "maria@x.co", address: "CRA 1 # 2-3", personType: "Person" });
    expect(back.paymentMethod).toBe("Tarjeta");
    expect(back.netConfirmed).toBe(true);
  });
});
