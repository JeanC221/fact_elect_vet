import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QuickEditDrawer } from "@/components/QuickEditDrawer";
import { buildQuickEditDetailFromQueueRow, type ConsultationQueueRow, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";
import type { EmissionGate } from "@/mappers/emissionModeState";
import type { QueueStateWire } from "@/mappers/queueStateWire";
import { blockerNote, directEmissionBlockers, emissionBlockers, initialValues, withPaymentMode, type Blocker, type BlockerCode, type DirectContext, type EmissionInput } from "@/mappers/emissionEligibility";

/**
 * E.1 (`docs/AUDIT_REPORT.md` §22.1, §22.9). One rule for the drawer's «Emitir» and the queue's
 * direct «Facturar». Every D-row has a case that turns it on and checks the text; the shared table
 * renders the real drawer and compares its button with `emissionBlockers(…).length === 0`.
 */

const OPEN: EmissionGate = { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: "confirmed" };
const CLOSED: EmissionGate = { mode: "sandbox", modeConfirmed: false, canEmit: false, reason: "unconfirmed" };
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 80 #45-23", city: "Barranquilla" };
const company = { ...person, firstName: "", lastName: "", organizationName: "Veterinaria Los Andes SAS", customerType: "1" };
const ITEMS = [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }];
const PENDING: QueueStateWire = { state: "PENDIENTE", reason: null, message: null };

function detail(over: Partial<QuickEditDetail> = {}): QuickEditDetail {
  return {
    id: "C1", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789", email: "a@b.co", phone: "3105550101",
    patientName: "Firulais", paymentMethod: "Efectivo", paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000, items: ITEMS,
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, customer: person, ...over,
  };
}

/** Everything configured: what the drawer gets on a normal day. */
const SETTINGS = { gate: OPEN, documentTypeId: 1, sellerId: 2, unmappedItems: [] as const };

function input(d: QuickEditDetail = detail(), over: Partial<EmissionInput> = {}, values: Partial<QuickEditFormValues> = {}): EmissionInput {
  return { ...SETTINGS, detail: d, values: { ...initialValues(d), ...values }, ...over };
}

const codes = (bs: readonly Blocker[]): BlockerCode[] => bs.map((b) => b.code);
const find = (bs: readonly Blocker[], code: BlockerCode): Blocker | undefined => bs.find((b) => b.code === code);

function row(over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow {
  return {
    id: "C1", clientId: "K1", clientName: "María José Pérez Gómez", clientDoc: "CC 123456789", customer: person, identificationType: "CC", identificationNumber: "123456789",
    email: "a@b.co", phone: "3105550101", items: ITEMS, patientName: "Firulais", total: 85000, paymentMethod: "Pendiente", provetStatus: "closed",
    createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: PENDING, ...over,
  };
}
const CTX: DirectContext = { ...SETTINGS };

describe("initialValues (moved from the drawer, unchanged)", () => {
  it("Provet's own name halves win over splitting the shown name; no payment method, net unconfirmed", () => {
    const v = initialValues(detail({ clientName: "Otro Nombre Distinto", customer: { ...person, firstName: "Ana", lastName: "Ruiz Gómez" }, paymentMethod: "" }));
    expect(v).toMatchObject({ personType: "Person", firstName: "Ana", lastName: "Ruiz Gómez", paymentMethod: "", paidAmount: 85000, netConfirmed: false, address: "Calle 80 #45-23", cityKey: "barranquilla" });
  });
});

describe("emissionBlockers — the drawer's conditions (D8–D27)", () => {
  it("a complete form with everything configured has no blocker", () => {
    expect(emissionBlockers(input())).toEqual([]);
  });

  // [code, how to turn it on, row text it must carry]
  const cases: [BlockerCode, EmissionInput, string | RegExp][] = [
    ["D2", input(detail(), { rowState: { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null }, queueStateStatus: "ok" }), /antes del inicio de la app/],
    ["D6", input(detail(), { rowState: { state: "FACTURADO", reason: null, message: null, invoiceId: "FV-3-9" }, queueStateStatus: "ok" }), /ya fue facturada \(factura FV-3-9\)/],
    ["D8", input(detail(), { emissionBlocked: true }), "Resultado sin confirmar · no la facture de nuevo"],
    ["D9", input(detail(), { rejected: true }), "Rechazada por la DIAN · corríjala en Siigo Nube"],
    ["D10", input(detail({ fullyReversed: true, items: [{ ...ITEMS[0], lineTotal: 0 }] }), {}, { paidAmount: 85000 }), "Revertida por nota crédito · nada que facturar"],
    ["D11", input(detail({ totalMismatch: { expectedTotal: 90000, itemsTotal: 85000 } as never })), "Los totales de Provet no cuadran · use Revisar"],
    ["D12", input(detail({ hasCreditNote: true })), "Tiene nota crédito · confirme el neto en Revisar"],
    ["D13", input(detail({ total: 90000 })), "La suma de las líneas no cuadra con el total · use Revisar"],
    ["D14", input(detail({ items: [], total: 0 }), {}, { paidAmount: 0.01 }), "Falta el producto de respaldo en Siigo (administración)"],
    ["D15", input(detail(), { unmappedItems: [{ name: "Vacuna", code: "V1", reason: "no_mapping" }] }), "«Vacuna» no tiene producto en Siigo (administración)"],
    ["D16", input(detail(), { sellerId: undefined }), "Falta comprobante y vendedor (administración)"],
    ["D17", input(detail(), { gate: CLOSED }), /Para no emitir una factura sin validez/],
    ["D18", input(detail({ customer: { ...person, lastName: "" }, clientName: "María" })), "Faltan nombres y apellidos del cliente · use Revisar"],
    ["D19", input(detail({ identificationNumber: "12" })), "Documento del cliente inválido · use Revisar"],
    ["D20", input(detail({ email: "ana@" })), "Correo del cliente vacío o inválido · use Revisar"],
    ["D21", input(detail({ phone: "310" })), "Teléfono del cliente incompleto · use Revisar"],
    ["D22", input(detail({ customer: { ...person, street: "" } })), "Falta dirección o ciudad del cliente · use Revisar"],
    ["D23", input(detail({ paymentMethod: "" })), "Falta la forma de pago · use Revisar"],
    ["D24", input(detail({ items: [{ ...ITEMS[0], lineTotal: 0 }], total: 0 })), "Total $ 0 · nada que facturar"],
    ["D25", input(detail(), { isSubmitting: true }), ""],
    ["D27", input(detail(), { providerChanged: true }), "Cambió en Provet mientras confirmaba · revise"],
  ];

  it.each(cases)("%s blocks, with its text", (code, on, text) => {
    const b = find(emissionBlockers(on), code);
    expect(b, code).toBeDefined();
    if (typeof text === "string") expect(b!.rowText).toBe(text);
    else expect(b!.rowText).toMatch(text);
  });

  it.each(cases)("%s: the same case without the condition does not carry it", (code) => {
    expect(codes(emissionBlockers(input()))).not.toContain(code);
  });

  it("D11/D12 are lifted by the human confirmation of the neto; D10 is not", () => {
    expect(codes(emissionBlockers(input(detail({ hasCreditNote: true }), {}, { netConfirmed: true })))).toEqual([]);
    const mismatch = detail({ totalMismatch: { expectedTotal: 90000, itemsTotal: 85000 } as never, total: 90000 });
    expect(codes(emissionBlockers(input(mismatch, {}, { netConfirmed: true, paidAmount: 85000 })))).toEqual([]);
  });

  it("D13 tolerates under one peso (Provet rounding) and blocks from one peso", () => {
    expect(codes(emissionBlockers(input(detail(), {}, { paidAmount: 85000.99 })))).not.toContain("D13");
    expect(codes(emissionBlockers(input(detail(), {}, { paidAmount: 84999 })))).toContain("D13");
  });

  it("D15 with several items names the count", () => {
    const two = [{ name: "A", code: "A", reason: "no_mapping" as const }, { name: "B", code: "B", reason: "no_mapping" as const }];
    expect(find(emissionBlockers(input(detail(), { unmappedItems: two })), "D15")!.rowText).toBe("2 ítems no tienen producto en Siigo (administración)");
  });

  it("D14 only without lines AND without a fallback product", () => {
    expect(codes(emissionBlockers(input(detail({ items: [], total: 0 }), { fallbackItemCode: "F1" }, { paidAmount: 0.01 })))).not.toContain("D14");
  });

  it("D16 with only the document type missing", () => {
    expect(codes(emissionBlockers(input(detail(), { documentTypeId: undefined })))).toContain("D16");
  });

  it("D18 for a company is the business name", () => {
    const b = find(emissionBlockers(input(detail({ customer: company, clientName: "" }))), "D18")!;
    expect(b.rowText).toBe("Falta la razón social del cliente · use Revisar");
    expect(b.label).toBe("razón social");
  });

  it("D21: no phone is fine, a short one is not", () => {
    expect(codes(emissionBlockers(input(detail({ phone: "" }))))).not.toContain("D21");
  });

  it("D22 without a city in Provet takes the admin default, and blocks without it", () => {
    const noCity = detail({ customer: { ...person, city: "Cali" } });
    expect(codes(emissionBlockers({ ...input(noCity), values: initialValues(noCity, { defaultCity: "bogota" }) }))).not.toContain("D22");
    expect(find(emissionBlockers(input(noCity)), "D22")!.label).toBe("ciudad");
  });

  it("D_FORM: a form error no D-row names still blocks (canSubmit was `parsed.success && …`)", () => {
    expect(find(emissionBlockers(input(detail(), {}, { netConfirmed: "x" as never })), "D_FORM")!.rowText).toBe("Faltan datos del cliente · use Revisar");
    expect(codes(emissionBlockers(input(detail(), {}, { personType: "Otro" as never })))).toContain("D_FORM");
  });

  it("D24: more than 2 decimals has its own text", () => {
    expect(find(emissionBlockers(input(detail(), {}, { paidAmount: 85000.001 })), "D24")!.rowText).toBe("Valor con más de 2 decimales · use Revisar");
  });

  it("rowState only counts when the server's verdict is trusted (status ok), as the drawer did", () => {
    const facturado = { rowState: { state: "FACTURADO", reason: null, message: null } as QueueStateWire };
    expect(codes(emissionBlockers(input(detail(), { ...facturado, queueStateStatus: "unavailable" })))).toEqual([]);
    expect(codes(emissionBlockers(input(detail(), { rowState: { state: "EN_EDICION", reason: "editing_elsewhere", message: null }, queueStateStatus: "ok" })))).toEqual([]);
  });

  it("D26 «Posible factura en Siigo» is not a condition of the rule", () => {
    expect(directEmissionBlockers(row({ externalMatch: { kind: "many", names: ["FV-3-1", "FV-3-2"] } }), CTX).map((b) => b.code)).toEqual(["D23"]);
  });

  it("drawer reasons keep the E-02 order and link targets", () => {
    const bs = emissionBlockers(input(detail({ email: "", phone: "1", paymentMethod: "", customer: { ...person, street: "", city: "" } }), { unmappedItems: [{ name: "V", code: "V", reason: "no_mapping" }], sellerId: undefined }));
    expect(bs.filter((b) => b.label).map((b) => b.label)).toEqual(["producto en Siigo de «V»", "comprobante y vendedor (administración)", "correo válido", "teléfono válido", "dirección", "ciudad", "forma de pago"]);
    expect(bs.filter((b) => b.fiscal).map((b) => b.target)).toEqual(["qe-address", "qe-cityKey"]);
  });
});

describe("directEmissionBlockers — the queue's own conditions (D1–D7, D28)", () => {
  it("until phase P every row is blocked by the payment method alone (§22.2): never a default", () => {
    expect(directEmissionBlockers(row(), CTX)).toEqual([{ code: "D23", rowText: "Falta la forma de pago · use Revisar", label: "forma de pago", target: "qe-paymentMethod" }]);
  });

  const cases: [BlockerCode, ConsultationQueueRow, DirectContext, string][] = [
    ["D1", row(), { ...CTX, viewOnly: true }, ""],
    ["D2", row({ queueState: { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null } }), CTX, ""],
    ["D3", row({ externalMatch: { kind: "one", name: "FV-3-7" } }), CTX, ""],
    ["D4", row({ provetStatus: "pending" }), CTX, "Sin finalizar en Provet"],
    ["D5", row({ queueState: null }), CTX, "No se pudo comprobar el estado · espere o recargue"],
    ["D6", row({ queueState: { state: "EN_PROCESO", reason: "emitting", message: "Ana la está emitiendo" } }), CTX, "Ana la está emitiendo"],
    ["D7", row({ queueState: { state: "EN_EDICION", reason: "editing_elsewhere", message: null, editing: { mine: false, role: "employee", until: "2026-10-31T16:00:00Z", name: "Ana" } } }), CTX, "La está revisando Ana · use Revisar"],
    ["D8", row(), { ...CTX, emissionBlocked: true }, "Resultado sin confirmar · no la facture de nuevo"],
    ["D9", row(), { ...CTX, rejected: true }, "Rechazada por la DIAN · corríjala en Siigo Nube"],
    ["D12", row({ hasCreditNote: true }), CTX, "Tiene nota crédito · confirme el neto en Revisar"],
    ["D27", row(), { ...CTX, providerChanged: true }, "Cambió en Provet mientras confirmaba · revise"],
    ["D28", row({ identificationNumber: "222222222222", clientDoc: "CC 222222222222" }), CTX, "Consumidor final · use Revisar"],
  ];

  it.each(cases)("%s blocks, with its text", (code, r, ctx, text) => {
    const b = find(directEmissionBlockers(r, ctx), code);
    expect(b, code).toBeDefined();
    expect(b!.rowText).toBe(text);
    expect(Boolean(b!.hidesButton)).toBe(["D1", "D2", "D3"].includes(code));
  });

  it.each(cases)("%s: off by default", (code) => {
    expect(codes(directEmissionBlockers(row(), CTX))).not.toContain(code);
  });

  it("D6 without a server message has a fixed text; D2 is not repeated as D6", () => {
    expect(find(directEmissionBlockers(row({ queueState: { state: "ERROR", reason: "unknown", message: null } }), CTX), "D6")!.rowText).toBe("Esta consulta no se puede facturar en este momento.");
    expect(codes(directEmissionBlockers(row({ queueState: { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null } }), CTX))).toEqual(["D2", "D23"]);
  });

  it("D7: the holder without a name is «otro puesto»; my own lock does not block", () => {
    const editing = (mine: boolean, name: string | null): ConsultationQueueRow => row({ queueState: { state: "EN_EDICION", reason: "editing_elsewhere", message: null, editing: { mine, role: "admin", until: "2026-10-31T16:00:00Z", name } } });
    expect(find(directEmissionBlockers(editing(false, null), CTX), "D7")!.rowText).toBe("La está revisando otro puesto · use Revisar");
    expect(codes(directEmissionBlockers(editing(true, "Yo"), CTX))).not.toContain("D7");
  });

  it("D28 reads the document digits only (dots/dashes do not hide it)", () => {
    expect(codes(directEmissionBlockers(row({ identificationNumber: "222.222.222.222" }), CTX))).toContain("D28");
  });

  it("blockerNote: first text plus «y N más» over distinct texts; nothing for D25 alone", () => {
    expect(blockerNote(directEmissionBlockers(row({ email: "", hasCreditNote: true }), CTX))).toBe("Correo del cliente vacío o inválido · use Revisar y 2 más");
    expect(blockerNote(directEmissionBlockers(row(), CTX))).toBe("Falta la forma de pago · use Revisar");
    expect(blockerNote([{ code: "D25", rowText: "" }])).toBeNull();
    expect(blockerNote([])).toBeNull();
  });
});

/** Shared case table: the drawer as rendered vs the rule, and the direct button vs the untouched drawer. */
interface DrawerCase { name: string; detail: QuickEditDetail; props: Record<string, unknown> }
const DRAWER_CASES: DrawerCase[] = [
  { name: "complete", detail: detail(), props: {} },
  { name: "D2 fuera de corte", detail: detail(), props: { rowState: { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null }, queueStateStatus: "ok" } },
  { name: "D6 facturada", detail: detail(), props: { rowState: { state: "FACTURADO", reason: null, message: null }, queueStateStatus: "ok" } },
  { name: "D6 unverified status does not block", detail: detail(), props: { rowState: { state: "FACTURADO", reason: null, message: null }, queueStateStatus: "unavailable" } },
  { name: "EN_EDICION does not block the drawer", detail: detail(), props: { rowState: { state: "EN_EDICION", reason: "editing_elsewhere", message: null }, queueStateStatus: "ok" } },
  { name: "D8", detail: detail(), props: { emissionBlocked: true } },
  { name: "D9", detail: detail(), props: { errorCode: "rejected", errorMessage: "Rechazada. Corríjala." } },
  { name: "D10", detail: detail({ fullyReversed: true, items: [{ ...ITEMS[0], lineTotal: 0 }] }), props: {} },
  { name: "D11", detail: detail({ totalMismatch: { expectedTotal: 90000, itemsTotal: 85000 } as never, total: 90000 }), props: {} },
  { name: "D12", detail: detail({ hasCreditNote: true }), props: {} },
  { name: "D13", detail: detail({ total: 90000 }), props: {} },
  { name: "D14", detail: detail({ items: [], total: 0 }), props: {} },
  { name: "D14 with fallback", detail: detail({ items: [], total: 0 }), props: { fallbackItemCode: "F1" } },
  { name: "D15", detail: detail(), props: { unmappedItems: [{ name: "V", code: "V", reason: "no_mapping" }] } },
  { name: "D16", detail: detail(), props: { documentTypeId: undefined } },
  { name: "D17", detail: detail(), props: { gate: CLOSED } },
  { name: "D18", detail: detail({ customer: { ...person, lastName: "" }, clientName: "María" }), props: {} },
  { name: "D18 company", detail: detail({ customer: company, clientName: "" }), props: {} },
  { name: "D19", detail: detail({ identificationNumber: "12" }), props: {} },
  { name: "D20", detail: detail({ email: "" }), props: {} },
  { name: "D21", detail: detail({ phone: "31" }), props: {} },
  { name: "D22", detail: detail({ customer: { ...person, street: "", city: "" } }), props: {} },
  { name: "D22 default city", detail: detail({ customer: { ...person, city: "Cali" } }), props: { defaultCity: "medellin" } },
  { name: "D23", detail: detail({ paymentMethod: "" }), props: {} },
  { name: "D24", detail: detail({ items: [{ ...ITEMS[0], lineTotal: 0 }], total: 0 }), props: {} },
  { name: "D25", detail: detail(), props: { isSubmitting: true } },
  { name: "D28 consumidor final (drawer allows it)", detail: detail({ identificationNumber: "222222222222" }), props: {} },
];

/** `canSubmit` as the person sees it: the «Emitir» button exists and is not disabled. */
function drawerCanSubmit(c: DrawerCase): boolean {
  const out = renderToStaticMarkup(createElement(QuickEditDrawer, { ...SETTINGS, detail: c.detail, isSubmitting: false, errorMessage: null, onClose: () => {}, onSubmit: () => {}, ...c.props } as never));
  const button = out.match(/<button[^>]*data-testid="emit-button"[^>]*>/)?.[0];
  return button !== undefined && !/\sdisabled=""/.test(button);
}

function ruleInput(c: DrawerCase): EmissionInput {
  const p = c.props as Partial<EmissionInput> & { errorCode?: string; defaultCity?: string };
  return { ...SETTINGS, ...p, detail: c.detail, values: initialValues(c.detail, { defaultCity: p.defaultCity }), rejected: p.errorCode === "rejected" };
}

describe("shared case table (E.1 acceptance)", () => {
  it.each(DRAWER_CASES.map((c) => [c.name, c] as const))("drawer canSubmit = (emissionBlockers === []): %s", (_, c) => {
    expect(drawerCanSubmit(c)).toBe(emissionBlockers(ruleInput(c)).length === 0);
  });

  it("the table really has both outcomes", () => {
    const outcomes = DRAWER_CASES.map(drawerCanSubmit);
    expect(outcomes).toContain(true);
    expect(outcomes.filter((x) => !x).length).toBeGreaterThan(20);
  });

  const DIRECT_ONLY = new Set<BlockerCode>(["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D28"]);
  const ROWS: [string, ConsultationQueueRow, DirectContext][] = [
    ["plain", row(), CTX],
    ["credit note", row({ hasCreditNote: true }), CTX],
    ["mismatch", row({ totalMismatch: { expectedTotal: 90000, itemsTotal: 85000 } as never, total: 90000 }), CTX],
    ["bad email + no seller", row({ email: "x" }), { ...CTX, sellerId: undefined }],
    ["editing elsewhere", row({ queueState: { state: "EN_EDICION", reason: "editing_elsewhere", message: null, editing: { mine: false, role: "employee", until: "2026-10-31T16:00:00Z", name: null } } }), CTX],
    ["consumidor final", row({ identificationNumber: "222222222222" }), CTX],
    ["unverified state", row({ queueState: null }), CTX],
    ["invoiced", row({ queueState: { state: "FACTURADO", reason: null, message: "Facturada" } }), CTX],
    ["outside cutoff", row({ queueState: { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: null } }), CTX],
    ["held + gate", row(), { ...CTX, emissionBlocked: true, gate: CLOSED }],
    ["phone width", row(), { ...CTX, viewOnly: true }],
    ["external one", row({ externalMatch: { kind: "one", name: "FV-3-1" } }), CTX],
    ["no lines, fallback", row({ items: [], total: 0 }), { ...CTX, fallbackItemCode: "F1" }],
  ];

  it.each(ROWS)("direct = untouched drawer + only D1–D7/D28: %s", (_, r, ctx) => {
    const d = buildQuickEditDetailFromQueueRow(r);
    const drawer = codes(emissionBlockers({ ...ctx, detail: d, values: initialValues(d, ctx), rowState: r.queueState ?? null, queueStateStatus: "ok" }));
    const direct = codes(directEmissionBlockers(r, ctx));
    for (const code of drawer) expect(direct, `drawer blocks with ${code}`).toContain(code);
    for (const code of direct.filter((c) => !drawer.includes(c))) expect(DIRECT_ONLY.has(code), `extra ${code}`).toBe(true);
    expect(direct.length).toBeGreaterThan(0);
  });

  it("the drawer opened on a queue row cannot emit untouched either (no payment method until P)", () => {
    expect(drawerCanSubmit({ name: "row", detail: buildQuickEditDetailFromQueueRow(row()), props: {} })).toBe(false);
  });
});

describe("withPaymentMode — the drawer's credit substitution, shared with the direct rule (Plan D · D1, V-3)", () => {
  it("credit fixes the method to the A2 label; cash and no mode leave the form as typed (never a default)", () => {
    const v = initialValues(detail({ paymentMethod: "" }));
    expect(withPaymentMode(v, "credito")).toEqual({ ...v, paymentMethod: "Crédito" });
    expect(withPaymentMode(v, "contado")).toBe(v);
    expect(withPaymentMode(v, undefined)).toBe(v);
  });

  it("V-3: in credit a complete row has no blocker; in cash it keeps D23", () => {
    expect(directEmissionBlockers(row(), { ...CTX, paymentMode: "credito" })).toEqual([]);
    expect(codes(directEmissionBlockers(row(), { ...CTX, paymentMode: "contado" }))).toEqual(["D23"]);
  });

  it("credit: the drawer opened on a queue row emits untouched, as the direct rule says", () => {
    const c = { name: "row credit", detail: buildQuickEditDetailFromQueueRow(row()), props: { paymentMode: "credito" } };
    expect(drawerCanSubmit(c)).toBe(true);
  });
});
