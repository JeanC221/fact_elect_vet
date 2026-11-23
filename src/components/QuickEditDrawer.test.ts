import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Plan CF · CF7: these tests predate the Siigo-driven customer block. They run with the read «sin confirmar», the state
// that keeps every customer field open and E-02 (errors after a touch): the drawer as it behaved before. The other
// states are covered by `QuickEditDrawer.estados.test.ts`.
vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: { status: "unavailable" }, retry: () => {} }) }));
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { ReconciliationBar } from "@/components/ReconciliationBar";
import { quickEditFormSchema, quickEditFormStoredSchema, buildInvoicePayloadFromQuickEdit, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { IDENTIFICATION_TYPES, identificationTypes } from "@/mappers/identificationTypes";

function detail(over: Partial<QuickEditDetail> = {}): QuickEditDetail {
  return {
    id: "C1", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", patientName: "Firulais", paymentMethod: "Efectivo",
    paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 1000,
    items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 1000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
    totalMismatch: null, fullyReversed: false, ...over,
  };
}

function html(d: QuickEditDetail): string {
  return renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never,
    onClose: () => {}, onSubmit: () => {},
  }));
}

const options = { mapping: { items: [{ provetCode: "P1", siigoProductId: "ID-P1" }], payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }], version: 1, updatedAt: "2026-10-07T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 1 }, siigoProducts: [{ id: "ID-P1", code: "P1", name: "Consulta" }], mode: "sandbox" as const, documentTypeId: 1, sellerId: 1 };
const company = { firstName: "", lastName: "", organizationName: "Veterinaria Los Andes SAS", customerType: "1", street: "", city: "" };
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "", city: "" };

describe("QuickEditDrawer (9.7)", () => {
  it.each(identificationTypes)("type %s: option with catalog label and its format hint", (t) => {
    const out = html(detail({ identificationType: t, identificationNumber: t === "NIT" ? "900123456" : "123456" }));
    expect(out).toContain(IDENTIFICATION_TYPES[t].label);
    expect(out).toContain(`value="${t}" selected`.replace(" selected", "")); // option present
    expect(out).toMatch(t === "NIT" ? /dígito de verificación/ : new RegExp(`${t}: (3–13 dígitos|1–20 letras o números)`));
  });

  it("NIT shows the computed DV live (900123456-8)", () => {
    const out = html(detail({ identificationType: "NIT", identificationNumber: "900123456" }));
    expect(out).toContain("NIT a emitir: 900123456-<strong>8</strong>");
  });

  it("ambiguous NIT shows the warning instead of the DV", () => {
    const out = html(detail({ identificationType: "NIT", identificationNumber: "9001234568" }));
    expect(out).toContain('data-testid="nit-ambiguous"');
    expect(out).not.toContain("nit-dv");
  });

  it("non-NIT types show no DV line", () => {
    expect(html(detail())).not.toContain("nit-dv");
  });

  it("person from Provet: separate Nombres/Apellidos, verbatim", () => {
    const out = html(detail({ customer: person }));
    expect(out).toContain("Nombres");
    expect(out).toContain('value="María José"');
    expect(out).toContain('value="Pérez Gómez"');
    expect(out).not.toContain("Razón social");
  });

  it("company: razón social field, no name halves", () => {
    const out = html(detail({ clientName: "Veterinaria Los Andes SAS", customer: company }));
    expect(out).toContain("Razón social");
    expect(out).not.toContain("Apellidos");
  });

  it("row without customer (old cache): Person with the name split from the text", () => {
    const out = html(detail({ clientName: "Juan Pérez" }));
    expect(out).toContain('value="Juan"');
    expect(out).toContain('value="Pérez"');
  });
});

const base: QuickEditFormValues = {
  name: "Juan Pérez", identificationType: "CC", identificationNumber: "123456", email: "a@b.co", phone: "3105550101",
  paymentMethod: "Efectivo", paidAmount: 1000, netConfirmed: false, address: "Calle 1 # 2-3", cityKey: "barranquilla", fiscalResponsibility: "R-99-PN",
};

describe("form schema with person/company fields (9.7)", () => {
  it("Person needs both names; Company does not", () => {
    expect(quickEditFormSchema.safeParse({ ...base, personType: "Person", firstName: "Juan", lastName: "" }).success).toBe(false);
    expect(quickEditFormSchema.safeParse({ ...base, personType: "Person", firstName: "Juan", lastName: "Pérez" }).success).toBe(true);
    expect(quickEditFormSchema.safeParse({ ...base, personType: "Company", firstName: "", lastName: "" }).success).toBe(true);
  });

  it("a pre-9.7 formSnapshot (no new fields) still parses with the tolerant schema, and a new one too", () => {
    expect(quickEditFormStoredSchema.safeParse(base).success).toBe(true);
    expect(quickEditFormStoredSchema.safeParse({ ...base, personType: "Company", firstName: "", lastName: "" }).success).toBe(true);
  });

  it("the typed halves reach Siigo as-is; Company goes out as one element", () => {
    const d = detail({ customer: person });
    const personPayload = buildInvoicePayloadFromQuickEdit([], [], [], "C1", { ...base, name: "María José Pérez Gómez", personType: "Person", firstName: "María José", lastName: "Pérez Gómez" }, options, d);
    expect(personPayload?.customer.person_type).toBe("Person");
    expect(personPayload?.customer.name).toEqual(["María José", "Pérez Gómez"]);
    const companyPayload = buildInvoicePayloadFromQuickEdit([], [], [], "C1", { ...base, identificationType: "NIT", identificationNumber: "900123456-8", name: "Veterinaria Los Andes SAS", personType: "Company" }, options, d);
    expect(companyPayload?.customer.person_type).toBe("Company");
    expect(companyPayload?.customer.name).toEqual(["Veterinaria Los Andes SAS"]);
  });

  it("toggle overrides Provet's reading: a person row switched to Company emits Company", () => {
    const p = buildInvoicePayloadFromQuickEdit([], [], [], "C1", { ...base, name: "Clínica X", personType: "Company" }, options, detail({ customer: person }));
    expect(p?.customer.person_type).toBe("Company");
  });
});

describe("QuickEditDrawer address and city (9.10)", () => {
  const render = (d: QuickEditDetail, defaultCity: string | null = null) => renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, defaultCity,
    gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {},
  }));
  const selectedCity = (out: string) => out.match(/data-testid="city-select"[^>]*>.*?<option value="([^"]*)" selected=""/)?.[1] ?? "";
  // CF7 (decision 7): the button carries no amount — «Emitir factura», not «Emitir factura de $ …».
  const emitDisabled = (out: string) => /<button[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura</.test(out);

  it("Provet's street prefilled and its city preselected by exact match; Provet's text shown", () => {
    const out = render(detail({ customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }), "barranquilla");
    expect(out).toContain('value="Cra 15 #92-38"');
    expect(selectedCity(out)).toBe("medellin");
    expect(out).toMatch(/Ciudad<small[^>]*>Provet<\/small>/); // CF7: the origin label replaces «En Provet: Medellín»
    expect(emitDisabled(out)).toBe(false); // control: the regex sees an enabled button
  });

  it("no match → the admin default city is preselected and visible", () => {
    expect(selectedCity(render(detail({ customer: { ...person, street: "Calle 1", city: "Cali" } }), "barranquilla"))).toBe("barranquilla");
  });

  it("no match and no default → no city selected, a message, and the button stays disabled", () => {
    const out = render(detail({ customer: { ...person, street: "Calle 1", city: "Cali" } }));
    expect(selectedCity(out)).toBe("");
    expect(out).toContain("Seleccione la ciudad");
    expect(emitDisabled(out)).toBe(true);
  });

  it("empty street → message and disabled button", () => {
    const out = render(detail({ customer: { ...person, street: "", city: "Medellín" } }));
    expect(out).toContain("Dirección requerida");
    expect(emitDisabled(out)).toBe(true);
  });

  // CF7 (decision 9): «Dirección, ciudad y responsabilidad solo se usan si…» is gone; «sin confirmar» says it in its own note.
  it("says Siigo uses its own data if the customer already exists (rama X)", () => {
    expect(render(detail({ customer: { ...person, street: "Calle 1", city: "Medellín" } }))).toContain("Si el cliente ya existe, Siigo usará sus datos.");
  });
});

describe("QuickEditDrawer — unmapped items (10.10)", () => {
  const render = (unmappedItems?: { name: string; code: string; reason: "no_mapping" | "product_not_in_catalog" | "fallback_not_in_catalog" }[], isAdmin = false) =>
    renderToStaticMarkup(createElement(QuickEditDrawer, {
      isAdmin,
      detail: detail({ customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }), isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1, unmappedItems,
      gate: { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: null } as never,
      onClose: () => {}, onSubmit: () => {},
    }));
  const submitDisabled = (out: string) => /<button type="button"[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura</.test(out); // CF7: no amount

  it("names each unmapped line and blocks the button before submit", () => {
    const out = render([{ name: "Consulta", code: "P1", reason: "no_mapping" }]);
    expect(out).toContain('data-testid="unmapped-items"');
    expect(out).toContain("«Consulta» (código P1 sin mapear)");
    expect(submitDisabled(out)).toBe(true);
  });

  it("the unmapped product is told once (the alert), not repeated in «Para emitir falta»", () => {
    const out = render([{ name: "Consulta", code: "P1", reason: "no_mapping" }]);
    expect(out).not.toContain("producto en Siigo de «Consulta»");
    expect(submitDisabled(out)).toBe(true);
  });

  it("E-04: reception is told to ask administration (no link to a screen it cannot open); admin keeps the text and the link", () => {
    const items = [{ name: "Consulta", code: "P1", reason: "no_mapping" as const }];
    const rec = render(items);
    expect(rec).toContain("«Consulta» no tiene producto en Siigo");
    expect(rec).toContain("Avise a Administración");
    expect(rec).toContain("Detalle para administración");
    expect(rec).not.toContain("Sin producto en Siigo</span>"); // CP3: the detail stays closed, the badge shows only once opened (DrawerPaymentParts.test)
    expect(rec).not.toContain("/settings/mapping");
    const adm = render(items, true);
    expect(adm).toContain("Ajustes → Catálogo");
    expect(adm).toContain('href="/settings/mapping"');
  });

  it("CP3: 20 ítems sin producto ⇒ detalle cerrado, aviso agrupado una sola vez y botón bloqueado", () => {
    const many = [...Array.from({ length: 14 }, (_, i) => ({ name: "Medicamento Recetado", code: `M${i}`, reason: "no_mapping" as const })), ...Array.from({ length: 6 }, (_, i) => ({ name: "GASES VENOSOS", code: `G${i}`, reason: "no_mapping" as const }))];
    const out = render(many);
    expect(out).toContain("«Medicamento Recetado» ×14, «GASES VENOSOS» ×6");
    expect(out.split("«Medicamento Recetado»").length - 1).toBeLessThanOrEqual(3);
    expect(out).toMatch(/aria-expanded="false"[^>]*>\s*<b>/);
    expect(out).not.toContain("<table");
    expect(submitDisabled(out)).toBe(true);
    expect(out).not.toContain("producto en Siigo de 20 ítems"); // not repeated in «Para emitir falta»
  });

  it("with every line mapped, no notice and the button stays enabled", () => {
    const out = render([]);
    expect(out).not.toContain("unmapped-items");
    expect(submitDisabled(out)).toBe(false);
    expect(submitDisabled(render())).toBe(false);
  });
});

describe("QuickEditDrawer — structure (14.8: E-01, E-02, E-03)", () => {
  const render = (d: QuickEditDetail, over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1,
    gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {}, ...over,
  }));
  const ready = detail({ total: 85000, items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } });

  it("V2.5: el título lleva el número de la factura de Provet, no «consulta #»", () => {
    const out = render({ ...ready, id: "11260004512" });
    expect(out).toContain("Emitir factura · Provet 11260004512");
    expect(out).not.toContain("consulta #11260004512");
  });
  // CF7 (decisions 7, 9): one price («Total factura»), no amount on the button, no «Total · Pagado · Cuadra» summary, no «Esc cierra».
  it("E-01: title says who is billed; one price, the button and the mode", () => {
    const out = render(ready);
    expect(out).toContain("Emitir factura · consulta #C1");
    expect(out).toContain("María José Pérez Gómez · Firulais");
    expect(out).toMatch(/Total factura<\/span><span[^>]*>\$ 85\.000</);
    expect(out).not.toContain("Pagado $ 85.000");
    expect(out).toMatch(/data-testid="emit-button"[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura</);
    expect(out).toContain("Producción");
    expect(out).not.toContain("Esc cierra");
    expect(out).not.toContain("missing-reasons");
  });

  // CF7: sections «Se factura a» / «Pago» / «Detalle»; payment as a ledger («Forma ··· Contado», «Medio»); labels carry their origin.
  it("E-01: fields are grouped and labelled for their inputs", () => {
    const out = render(ready);
    for (const t of ["Se factura a", "Pago", "Detalle", "Tipo de documento", "Número de documento", "Forma", "Contado", "Medio"]) expect(out).toContain(t);
    expect(out).toMatch(/<label for="qe-email"[^>]*>Correo(<small[^>]*>[^<]*<\/small>)?<\/label><input[^>]*id="qe-email"/);
  });

  // CF7 (option B): no fold — a customer built from the form shows address, city and responsibility inline; their errors on sight.
  it("E-01: address, city and responsibility are inline (no fold) and their errors show without a touch", () => {
    expect(render(ready)).not.toContain("<details");
    expect(render(ready)).toContain('id="qe-address"');
    expect(render(detail({ customer: { ...person, street: "", city: "Medellín" } }))).toContain('id="qe-address-err"');
  });

  it("E-02: a disabled button lists what is missing; the field errors wait for a touch", () => {
    const out = render(detail({ email: "", identificationNumber: "", paymentMethod: "", customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }));
    expect(out).toContain('data-testid="missing-reasons"');
    for (const t of ["número de documento", "correo válido", "forma de pago"]) expect(out).toContain(`>${t}</button>`);
    expect(out).not.toContain("Revise el correo");
    expect(out).not.toContain("Escriba el correo");
    expect(emitDisabledAny(out)).toBe(true);
  });

  it("E-03: an unbalanced payment says the gap in words, in formatted pesos", () => {
    const out = render(ready);
    expect(out).not.toContain("reconciliation-bar");
    const short = renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 85000, paidAmount: 80000 }));
    expect(short).toContain("Faltan $ 5.000");
    expect(short).toContain("$ 80.000");
    expect(renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 85000, paidAmount: 90000 }))).toContain("Sobran $ 5.000");
    expect(renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 85000, paidAmount: 85000 }))).toContain("Cuadra");
  });

  it("under one peso is rounding, not a gap: nothing is shown and Emitir is not blocked by it", () => {
    expect(renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 2711500.04, paidAmount: 2711500 }))).toContain("Cuadra");
    const out = render(detail({ total: 85000, items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000.04 }], customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }));
    expect(out).not.toContain("unbalanced-note");
    // CF7 (H7): «Pagado» and its bar show only when it does not match; matched, the ledger says nothing more.
    expect(out).not.toContain("reconciliation-bar");
    expect(emitDisabledAny(out)).toBe(false);
    expect(renderToStaticMarkup(createElement(ReconciliationBar, { consultationTotal: 85001, paidAmount: 85000 }))).toContain("Faltan $ 1");
  });
});

const emitDisabledAny = (out: string) => /<button[^>]*disabled=""[^>]*>(<svg[^>]*>.*?<\/svg>)?Emitir factura</.test(out); // CF7: no amount

describe("QuickEditDrawer — errors and blocks (14.9: E-05…E-12)", () => {
  const render = (over: Record<string, unknown> = {}, d: QuickEditDetail = ready) => renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1,
    gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: "confirmed" } as never, onClose: () => {}, onSubmit: () => {}, ...over,
  }));
  const ready = detail({ total: 85000, items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } });

  it("E-09: the translated message is the title; Siigo's raw text is folded below it, never instead of it", () => {
    const out = render({ errorMessage: "El dígito de verificación no corresponde al NIT", errorDetail: "The identification check digit is invalid.", errorCode: "invalid_nit_dv", errorQuickAction: "edit_identification" });
    expect(out).toContain("El dígito de verificación no corresponde al NIT");
    expect(out).toMatch(/<summary[^>]*>Mensaje de Siigo \(textual\)<\/summary>The identification check digit is invalid\./);
    expect(out).toContain("Corregir documento");
    expect(out).toMatch(/Reintentar emisión<\/button>/); // CF7: no amount on the button
  });

  it("E-08: a DIAN rejection quotes the DIAN text, says what to do and locks the button with the reason", () => {
    const out = render({ errorMessage: "La DIAN rechazó la factura FE-1-2191. No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube.", errorCode: "rejected", errorDetail: "Regla FAD06: El correo del adquiriente no es válido." });
    expect(out).toContain("La DIAN rechazó la factura FE-1-2191");
    expect(out).toContain("Mensaje de la DIAN (textual)");
    expect(out).toContain("Regla FAD06: El correo del adquiriente no es válido.");
    expect(out).toContain("<b>Qué hacer:</b> No la vuelva a emitir aquí");
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>Rechazada: se corrige en Siigo Nube</);
    // No DIAN text came back: the box is left out, the rest stays.
    expect(render({ errorMessage: "La DIAN rechazó la factura 9. No la vuelva a emitir aquí.", errorCode: "rejected" })).not.toContain("Mensaje de la DIAN");
  });

  it("E-10: an unknown outcome is the only thing to read; the button becomes «Cerrar el panel» and no retry is offered", () => {
    const out = render({ errorMessage: "No sabemos si la factura se creó. No la vuelva a emitir: la cola mostrará el resultado en unos segundos.", errorCode: "emission_response_lost", emissionBlocked: true });
    expect(out).toContain("No sabemos si la factura se creó");
    expect(out).toContain("Si en 30 minutos sigue «Resultado sin confirmar», avise a Administración");
    expect(out).toContain("Cerrar el panel");
    expect(out).not.toContain("No enviada");
    expect(out).not.toContain("Emitir factura de");
    expect(out).not.toContain("Reintentar emisión");
  });

  it("E-07: emitting shows progress in the footer (retry n of m), no blur layer, form kept visible", () => {
    const out = render({ isSubmitting: true, retryAttempt: 2, maxRetries: 5 });
    expect(out).toMatch(/Enviando la factura a Siigo( y la DIAN)?…/);
    expect(out).not.toContain("Emitiendo la factura a la DIAN");
    expect(out).toContain("Siigo está ocupado. Reintentando: intento 2 de 5.");
    expect(out).toContain("No cierre el panel ni recargue.");
    expect(out).not.toContain("backdrop-blur");
    expect(out).toContain("María José");
  });

  it("E-06: a row already invoiced elsewhere gets a title, a «Cerrar» button and the reason on the locked button", () => {
    const out = render({ queueStateStatus: "ok", rowState: { state: "FACTURADO", reason: null, invoiceId: "FE-1-2187" } });
    expect(out).toContain("Ya está facturada");
    expect(out).toContain("Esta consulta ya fue facturada (factura FE-1-2187) desde otro puesto.");
    expect(out).toContain("No se puede emitir: ya está facturada");
  });

  it("E-11: an unconfirmed mode blocks with the reason on the button and a «Reintentar» action", () => {
    const out = render({ gate: { mode: "sandbox", modeConfirmed: false, canEmit: false, reason: "unconfirmed" }, onRetryMode: () => {} });
    expect(out).toContain("Bloqueado hasta confirmar el modo");
    expect(out).toContain("Reintentar");
  });

  it("E-12: mismatch names both figures; the checkbox names the figure it confirms", () => {
    const out = render({}, detail({ total: 85000, items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 70000 }], totalMismatch: { expectedTotal: 85000, itemsTotal: 70000, deltaCents: 1500000 }, customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } }));
    expect(out).toContain("Los totales de Provet no cuadran");
    expect(out).toContain("La factura de Provet dice");
    expect(out).toContain("$ 85.000");
    expect(out).toContain("Las líneas suman");
    expect(out).toContain("Revisé las líneas: el valor a facturar es <b>$ 70.000</b>");
    expect(out).not.toContain("neto");
  });

  it("E-04: missing Siigo settings — reception cannot fix them and is told so", () => {
    const out = render({ documentTypeId: undefined });
    expect(out).toContain("Falta una configuración de Siigo");
    expect(out).toContain("usted no puede arreglarlo desde aquí");
    expect(out).not.toContain("/settings/mapping");
    expect(render({ documentTypeId: undefined, isAdmin: true })).toContain("Falta configurar el tipo de documento");
  });
});

describe("QuickEditDrawer — Plan D · D6: initialFocus (the queue's grey note opens the drawer on its field)", () => {
  const render = (d: QuickEditDetail, over: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1,
    gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {}, ...over,
  }));
  const noEmail = detail({ email: "", customer: { ...person, street: "Cra 15 #92-38", city: "Medellín" } });
  const noStreetNoEmail = detail({ email: "", customer: { ...person, street: "", city: "Medellín" } });

  it("without it, field errors wait for a touch (as before)", () => {
    expect(render(noEmail)).not.toContain('id="qe-email-err"');
    expect(render(noStreetNoEmail)).not.toContain('id="qe-email-err"');
  });

  it("with a target, the field errors are visible on the first render", () => {
    expect(render(noEmail, { initialFocus: { target: "qe-email" } })).toContain('id="qe-email-err"');
  });

  it("with `fiscal`, every field error is visible on the first render (CF7: no fold to open any more)", () => {
    const out = render(noStreetNoEmail, { initialFocus: { target: "qe-address", fiscal: true } });
    expect(out).not.toContain("<details");
    expect(out).toContain('id="qe-address-err"');
    expect(out).toContain('id="qe-email-err"');
  });
});
