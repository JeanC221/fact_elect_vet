import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrawerCustomerBlock } from "@/components/DrawerCustomerBlock";
import { DrawerCustomerFields } from "@/components/DrawerCustomerFields";
import { drawerCustomerView, type CustomerSelector } from "@/mappers/drawerCustomerView";
import { customerDataWarnings } from "@/mappers/customerDataWarnings";
import { formErrors } from "@/mappers/emissionEligibility";
import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import { CITY_KEYS } from "@/mappers/customerFiscalCatalog";

/** Plan CF · CF5 — presentation of the drawer's customer block per state of plan §2 (mapper CF1/CF2 decides; this only renders). */
const PROVET: QuickEditFormValues = {
  name: "ASUNCION MARIELA CARABALLO TORNE", personType: "Person", firstName: "ASUNCION MARIELA", lastName: "CARABALLO TORNE",
  identificationType: "CC", identificationNumber: "22426101", email: "dayanara0990@hotmail.com", phone: "", address: "CRA 43 # 70-12",
  cityKey: CITY_KEYS[0], fiscalResponsibility: "R-99-PN", paymentMethod: "Efectivo", paidAmount: 329800, netConfirmed: false,
};
const found = (name = "ASUNCION MARIELA CARABALLO TORNE", emails = ["dayanara0990@hotmail.com"]): SiigoCustomerState => ({ status: "found", name, emails });

function render(siigo: SiigoCustomerState, over: { form?: QuickEditFormValues; selector?: CustomerSelector; editingDocument?: boolean; shown?: Record<string, string> } = {}): string {
  const form = over.form ?? PROVET;
  const errors = formErrors(form);
  const view = drawerCustomerView({ siigo, provet: PROVET, form, selector: over.selector ?? "Person", errors });
  const warnings = customerDataWarnings({ form, provetCity: null, defaultCity: null, state: view.state });
  const fields = createElement(DrawerCustomerFields, { view, values: form, errors: over.shown ?? errors, warnings, origins: { name: "Provet" }, disabled: false, onChange: () => {}, onTouch: () => () => {} });
  return renderToStaticMarkup(createElement(DrawerCustomerBlock, { view, editingDocument: over.editingDocument ?? false, disabled: false, onRetry: () => {}, onEditDocument: () => {}, onDocumentChange: () => {}, onRestoreProvet: () => {} }, fields));
}

describe("DrawerCustomerBlock (CF5) — estados de §2", () => {
  it("existente: insignia verde, nombre y correo de Siigo, sin campos editables ni Reintentar", () => {
    const out = render(found());
    expect(out).toContain("✓ Cliente existente");
    expect(out).toContain("dayanara0990@hotmail.com");
    expect(out).not.toMatch(/id="qe-(email|address|firstName)"/);
    expect(out).not.toContain("Reintentar");
    expect(out).toContain('aria-label="Cambiar el documento"');
  });

  it("existente con otros datos: tabla Provet ↔ «Sale en la factura» y la nota de corregir en Siigo", () => {
    const out = render(found("LUCIA FERNANDA ORTEGA"));
    expect(out).toContain("Cliente existente · nombre distinto");
    expect(out).toContain("Sale en la factura");
    expect(out).toContain("LUCIA FERNANDA ORTEGA");
    expect(out).toContain("corríjalo en Siigo y recargue");
  });

  it("CP2: correo largo de Siigo — filas apiladas (sin tabla), dato a todo el ancho y con corte de línea", () => {
    const long = "soniapbetancourt.facturacion.clinica.veterinaria.principal@hotmail.com";
    const out = render(found(undefined, [long]), { form: { ...PROVET, email: "SONIAPBETANCOURT@HOTMAIL.COM" } });
    expect(out).toContain('data-testid="customer-differences"');
    expect(out).not.toContain("<table");
    expect(out).toContain("Provet");
    expect(out).toContain("Sale en la factura · dato de Siigo");
    expect(out).toContain(long);
    expect(out).toContain("break-words");
    expect(out).toContain("min-w-0");
  });

  it("CP2: la nota del existente con la bandera encendida es la de P-CP5; apagada no sale", () => {
    const view = drawerCustomerView({ siigo: found(undefined, ["x@y.co"]), provet: PROVET, form: PROVET, selector: "Person", errors: formErrors(PROVET), idOnly: true });
    const props = { view, editingDocument: false, disabled: false, onRetry: () => {}, onEditDocument: () => {}, onDocumentChange: () => {}, onRestoreProvet: () => {} };
    const out = renderToStaticMarkup(createElement(DrawerCustomerBlock, props));
    expect(out).toMatch(/<b[^>]*>La factura sale con los datos de Siigo\.<\/b>/);
    expect(out).toContain("Siigo ya tiene a este cliente: se envía solo su documento y Siigo usa su nombre, su correo y su dirección. Para cambiarlos, edite el cliente en Siigo Nube.");
    expect(render(found())).not.toContain("La factura sale con los datos de Siigo");
  });

  it("«nombre distinto» lleva el «?» con el globo aprobado; correo distinto, existente y nuevo no", () => {
    const name = render(found("LUCIA FERNANDA ORTEGA"));
    expect(name).toContain('aria-label="Qué es: Cliente existente · nombre distinto"');
    expect(render(found(undefined, ["otro@mail.com"]))).not.toContain("Qué es:");
    expect(render(found())).not.toContain("Qué es:");
    expect(render({ status: "not_found" })).not.toContain("Qué es:");
    const both = render(found("LUCIA FERNANDA ORTEGA", ["otro@mail.com"]));
    expect(both).toContain("Qué es: Cliente existente · nombre distinto");
  });

  it("existente sin correo en Siigo: aviso ámbar, instrucción y Reintentar; no es un bloqueo", () => {
    const out = render(found(undefined, []));
    expect(out).toContain("Cliente existente · sin correo en Siigo");
    expect(out).toContain("Agréguele un contacto con correo en Siigo Nube y pulse Reintentar");
    expect(out).toContain("Reintentar");
    expect(out).not.toContain('disabled=""');
  });

  it("nuevo: insignia azul, chips ✓/✕ y campos editables con ids qe-* y su origen", () => {
    const bad = { ...PROVET, email: "amolina@gmail", lastName: "", address: "" };
    const out = render({ status: "not_found" }, { form: bad });
    expect(out).toContain("Cliente nuevo");
    expect(out).toContain("✓ Documento");
    expect(out).toContain("✕ Correo");
    for (const id of ["firstName", "lastName", "identificationType", "identificationNumber", "email", "address", "cityKey", "fiscalResponsibility"]) expect(out).toContain(`id="qe-${id}"`);
    expect(out).toContain("Estos datos crean el cliente en Siigo");
    expect(out).toContain("Provet");
  });

  it("nuevo: los errores se ven al abrir (el padre pasa los errores ya calculados)", () => {
    const out = render({ status: "not_found" }, { form: { ...PROVET, email: "", address: "" } });
    expect(out).toContain("Escriba el correo");
    expect(out).toContain('aria-invalid="true"');
  });

  it("nuevo con el nombre completo en un solo campo: aviso ámbar que no es un error", () => {
    const out = render({ status: "not_found" }, { form: { ...PROVET, firstName: "ANDRÉS FELIPE MOLINA RUIZ", lastName: "" } });
    expect(out).toContain("Provet trae el nombre completo en un solo campo");
  });

  it("sin confirmar: insignia gris, campos como nuevo y Reintentar", () => {
    const out = render({ status: "unavailable" });
    expect(out).toContain("Sin confirmar en Siigo");
    expect(out).toContain("Reintentar");
    expect(out).toContain('id="qe-email"');
  });

  it("consumidor final: tercero y documento 222222222222, sin campos; enlace para volver al de Provet", () => {
    const out = render(found(), { selector: "FinalConsumer" });
    expect(out).toContain("Consumidor final");
    expect(out).toContain("222222222222");
    expect(out).not.toMatch(/id="qe-(email|firstName)"/);
    expect(out).toContain("Facturar a nombre del cliente de Provet");
  });

  it("documento cambiado: insignia «Distinto de Provet (CC …)» y «Volver al de Provet»", () => {
    const changed = { ...PROVET, identificationType: "NIT" as const, identificationNumber: "900123456", name: "", firstName: "", lastName: "", email: "", address: "" };
    const out = render({ status: "not_found" }, { form: changed });
    expect(out).toContain("Distinto de Provet (CC 22426101)");
    expect(out).toContain("Volver al de Provet");
  });

  it("editando el documento: tipo y número editables (ids qe-*) sin duplicarlos si ya son campos", () => {
    const existing = render(found(), { editingDocument: true });
    expect(existing.match(/id="qe-identificationNumber"/g)).toHaveLength(1);
    expect(existing.match(/id="qe-identificationType"/g)).toHaveLength(1);
    const fresh = render({ status: "not_found" }, { editingDocument: true });
    expect(fresh.match(/id="qe-identificationNumber"/g)).toHaveLength(1);
  });

  it("opción A: existente con la dirección vacía → solo ese campo aparece editable", () => {
    const out = render(found(), { form: { ...PROVET, address: "" } });
    expect(out).toContain('id="qe-address"');
    expect(out).not.toContain('id="qe-email"');
  });

  it("consultando: insignia «Consultando Siigo…» y sin Reintentar", () => {
    const out = render({ status: "loading" });
    expect(out).toContain("Consultando Siigo");
    expect(out).not.toContain("Reintentar");
  });
});
