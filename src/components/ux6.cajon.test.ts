import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrawerCustomerFields } from "@/components/DrawerCustomerFields";
import { DrawerPaymentLedger } from "@/components/DrawerPaymentLedger";
import { Drawer } from "@/components/ui/Drawer";
import { QueueRowActions } from "@/components/QueueRowActions";
import { drawerCustomerView } from "@/mappers/drawerCustomerView";
import { CITY_KEYS } from "@/mappers/customerFiscalCatalog";
import type { ConsultationQueueRow, QuickEditFormValues } from "@/mappers/consultationQueue";

const FORM: QuickEditFormValues = {
  name: "ANA RUIZ", personType: "Person", firstName: "ANA", lastName: "RUIZ", identificationType: "CC", identificationNumber: "52111222",
  email: "", phone: "", address: "CRA 1", cityKey: CITY_KEYS[0], fiscalResponsibility: "R-99-PN", paymentMethod: "Efectivo", paidAmount: 1000, netConfirmed: false,
};
const fields = (over: Partial<QuickEditFormValues> = {}, errors: Record<string, string> = {}, origins = {}): string => {
  const values = { ...FORM, ...over };
  const view = drawerCustomerView({ siigo: { status: "not_found" }, provet: FORM, form: values, selector: "Person", errors });
  return renderToStaticMarkup(createElement(DrawerCustomerFields, { view, values, errors, warnings: [], origins, disabled: false, onChange: () => {}, onTouch: () => () => {} }));
};
const input = (html: string, id: string): string => html.match(new RegExp(`<(?:input|select)[^>]*id="${id}"[^>]*>`))?.[0] ?? "";

describe("UX6 · cajón del cliente", () => {
  it("F-09 teléfono: inputMode tel y sin autocompletar", () => {
    const t = input(fields({ phone: "123" }, { phone: "x" }), "qe-phone"); // el teléfono solo se muestra si Provet lo trae inválido
    expect(t).toContain('inputMode="tel"');
    expect(t).toContain('autoComplete="off"');
  });
  it("F-09 documento: numérico solo para CC y TI (el NIT lleva guion; el pasaporte, letras)", () => {
    for (const k of ["CC", "TI"] as const) expect(input(fields({ identificationType: k }), "qe-identificationNumber")).toContain('inputMode="numeric"');
    for (const k of ["NIT", "PA", "CE"] as const) expect(input(fields({ identificationType: k }), "qe-identificationNumber")).not.toContain("inputMode");
  });
  it("F-04 el mensaje del correo sigue lo que falla", () => {
    expect(fields({ email: "ana.gmail.com" }, { email: "x" })).toContain("Falta la arroba (@)");
    expect(fields({ email: "ana @x.co" }, { email: "x" })).toContain("Quite los espacios del correo");
    expect(fields({ email: "ana@" }, { email: "x" })).toContain("le falta algo después de la arroba");
    expect(fields({ email: "" }, { email: "x" })).toContain("Escriba el correo");
  });
});

describe("UX6 · F-02 «Valor pagado»", () => {
  it("el campo editable de lo pagado se anuncia con su nombre", () => {
    const out = renderToStaticMarkup(createElement(DrawerPaymentLedger, { paymentMethod: "Efectivo", methodOptions: [], total: 1000, paid: 500, balanced: false, editingAmount: true, disabled: false, onMethodChange: () => {}, onPaidChange: () => {}, onEditAmount: () => {} }));
    expect(input(out, "qe-paidAmount")).toContain('aria-label="Valor pagado"');
  });
});

describe("UX6 · F-01 foco inicial del Drawer", () => {
  it("con `focusFirstError` el título puede recibir foco por programa (tabIndex −1) y sin él no cambia", () => {
    const on = renderToStaticMarkup(createElement(Drawer, { open: true, title: "T", onClose: () => {}, focusFirstError: true }, "x"));
    const off = renderToStaticMarkup(createElement(Drawer, { open: true, title: "T", onClose: () => {} }, "x"));
    expect(on).toMatch(/<h2[^>]*tabindex="-1"/i);
    expect(off).not.toMatch(/<h2[^>]*tabindex/i);
  });
});

describe("UX6 · C-14 motivo visible del botón deshabilitado", () => {
  const row = (extra: Partial<ConsultationQueueRow>): ConsultationQueueRow => ({
    id: "a", clientId: "c", clientName: "C", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "", items: [], patientName: "P",
    total: 1000, paymentMethod: "Efectivo", provetStatus: "closed", createdAt: new Date("2026-10-05T12:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false,
    queueState: { state: "PENDIENTE", reason: null, message: null }, ...extra,
  });
  const cell = (r: ConsultationQueueRow, disableActions = false) => renderToStaticMarkup(createElement(QueueRowActions, { row: r, disableActions, onReview: () => {} }));
  it("deshabilitado con motivo: el motivo se lee bajo el botón, además del title", () => {
    const out = cell(row({ fullyReversed: true }));
    expect(out).toMatch(/<span[^>]*text-xs[^>]*>Esta consulta fue facturada y luego revertida/);
  });
  it("habilitado (aunque tenga aviso en el title): sin línea visible", () => {
    expect(cell(row({ hasCreditNote: true }))).not.toContain("text-muted");
  });
  it("deshabilitado sin motivo (acciones en pausa): sin línea", () => {
    expect(cell(row({}), true)).not.toContain("text-muted");
  });
});
