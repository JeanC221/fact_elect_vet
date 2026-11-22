import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildQuickEditDetailFromQueueRow, type ConsultationQueueRow, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { snapshotMapping, type CatalogMapping } from "@/mappers/catalogMapping";
import { initialValues } from "@/mappers/emissionEligibility";
import type { EmissionGate } from "@/mappers/emissionModeState";
import { siigoInvoicePayloadSchema, type SiigoProduct } from "@/schemas/siigo";
import type { ApiRequestOptions } from "@/services/apiClient";
import { EMISSION_RESPONSE_LOST_CODE } from "@/services/errorTranslator";
import { emissionBody, emissionToast, gateRefusal, submitEmission, type EmissionDeps, type EmissionSettings, type EmissionTarget } from "@/services/invoiceEmissionClient";

/**
 * Plan D · D3 (`docs/PLAN_FACTURAR_DIRECTO.md` §2, §8). One send path for the drawer and the
 * direct button. The drawer's body is the literal captured from `page.tsx` BEFORE the move
 * (`handleSubmit`, line 498 at 72ac4d9): it must not change by one byte.
 */

// V2.3 — the wire format changed on purpose: the row key (Provet invoice number) and the two Provet ids lead.
const DRAWER_BODY = '{"documentKey":"11260000001","invoiceId":"18","consultationId":"9001","expectedTotal":85000,"payload":{"document":{"id":1},"date":"2026-11-16","customer":{"person_type":"Person","id_type":"13","identification":"123456789","branch_office":0,"name":["María José","Pérez Gómez"],"address":{"address":"Calle 80 #45-23","city":{"country_code":"Co","state_code":"08","city_code":"08001"}},"fiscal_responsibilities":[{"code":"R-99-PN"}],"contacts":[{"first_name":"María José","last_name":"Pérez Gómez","email":"a@b.co","phone":{"number":"3105550101"}}]},"seller":2,"items":[{"code":"CG","description":"Consulta","quantity":1,"taxed_price":50000},{"code":"VC","description":"Vacuna","quantity":1,"taxed_price":35000}],"payments":[{"id":5636,"value":85000}],"stamp":{"send":false},"mail":{"send":false}},"netConfirmed":false,"history":{"formSnapshot":{"name":"María José Pérez Gómez","personType":"Person","firstName":"María José","lastName":"Pérez Gómez","identificationType":"CC","identificationNumber":"123456789","email":"a@b.co","phone":"3105550101","address":"Calle 80 #45-23","cityKey":"barranquilla","fiscalResponsibility":"R-99-PN","paymentMethod":"Efectivo","paidAmount":85000,"netConfirmed":false},"patientName":"Firulais"}}';
const DRAWER_BODY_F8 = '{"documentKey":"11260000001","invoiceId":"18","consultationId":"9001","expectedTotal":85000,"payload":{"document":{"id":1},"date":"2026-11-16","customer":{"person_type":"Person","id_type":"13","identification":"123456789","branch_office":0,"name":["María José","Pérez Gómez"],"address":{"address":"Calle 80 #45-23","city":{"country_code":"Co","state_code":"08","city_code":"08001"}},"fiscal_responsibilities":[{"code":"R-99-PN"}],"contacts":[{"first_name":"María José","last_name":"Pérez Gómez","email":"a@b.co","phone":{"number":"3105550101"}}]},"seller":2,"items":[{"code":"CG","description":"Consulta","quantity":1,"taxed_price":50000},{"code":"VC","description":"Vacuna","quantity":1,"taxed_price":35000}],"payments":[{"id":5636,"value":85000}],"stamp":{"send":false},"mail":{"send":false}},"netConfirmed":false,"history":{"formSnapshot":{"name":"María José Pérez Gómez","personType":"Person","firstName":"María José","lastName":"Pérez Gómez","identificationType":"CC","identificationNumber":"123456789","email":"a@b.co","phone":"3105550101","address":"Calle 80 #45-23","cityKey":"barranquilla","fiscalResponsibility":"R-99-PN","paymentMethod":"Efectivo","paidAmount":85000,"netConfirmed":false},"patientName":"Firulais"},"confirmedExternalMatches":["FV-1-9"]}';

const OPEN: EmissionGate = { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: "confirmed" };
const CLOSED: EmissionGate = { mode: "sandbox", modeConfirmed: false, canEmit: false, reason: "unconfirmed" };
const products = [
  { id: "p-1", code: "CG", name: "Consulta", taxes: [], prices: [{ price_list: [{ position: 1, value: 50000 }] }] },
  { id: "p-2", code: "VC", name: "Vacuna", taxes: [] },
] as unknown as SiigoProduct[];
const mapping = snapshotMapping({
  items: [{ provetCode: "P1", siigoProductId: "p-1" }, { provetCode: "P2", siigoProductId: "p-2" }],
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }],
  version: 1, updatedAt: "2026-11-01T00:00:00.000Z", documentTypeId: 1, creditNoteDocumentTypeId: null, sellerId: 2,
} as CatalogMapping, products, "");
const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Calle 80 #45-23", city: "Barranquilla" };
const ROW = {
  id: "11260000001", consultationId: "9001", invoiceId: "18", clientId: "K1", clientName: "María José Pérez Gómez", clientDoc: "CC 123456789", customer: person, identificationType: "CC", identificationNumber: "123456789",
  email: "a@b.co", phone: "3105550101", items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 50000 }, { code: "P2", name: "Vacuna", quantity: 1, lineTotal: 35000 }],
  patientName: "Firulais", total: 85000, paymentMethod: "Pendiente", provetStatus: "closed",
  createdAt: new Date("2026-10-30T15:00:00Z"), totalMismatch: null, fullyReversed: false, hasCreditNote: false, queueState: { state: "PENDIENTE", reason: null, message: null },
} as ConsultationQueueRow;
const detail = buildQuickEditDetailFromQueueRow(ROW, mapping);
const values: QuickEditFormValues = { ...initialValues(detail, { defaultCity: "barranquilla" }), paymentMethod: "Efectivo" };
const settings = (gate: EmissionGate = OPEN): EmissionSettings => ({ mapping, siigoProducts: products, mode: "sandbox", documentTypeId: 1, sellerId: 2, gate });
const drawer: EmissionTarget = { consultationId: "11260000001", detail, origin: "drawer" };
const direct: EmissionTarget = { ...drawer, origin: "direct" };
const CUFE = "a".repeat(96);

type Answer = { ok: boolean; status: number; data: unknown } | Error;
function fakeDeps(...answers: Answer[]) {
  const calls: { path: string; opts: ApiRequestOptions }[] = [];
  let keys = 0;
  const deps: EmissionDeps = {
    request: async (path, opts) => {
      calls.push({ path, opts });
      const a = answers[Math.min(calls.length - 1, answers.length - 1)];
      if (a instanceof Error) throw a;
      return a as never;
    },
    newKey: () => `KEY${++keys}`,
    onRetry: vi.fn(),
  };
  return { deps, calls, bodies: () => calls.map((c) => JSON.stringify(c.opts.body)) };
}
const ok = (stamp: Record<string, unknown> | null, extra: Record<string, unknown> = {}): Answer => ({ ok: true, status: 200, data: { id: "inv-1", number: 2061, name: "FV-1-2061", stamp, ...extra } });
const fail = (status: number, code: string, message = "Mensaje del servidor."): Answer => ({ ok: false, status, data: { error: { code, message } } });

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-16T15:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

describe("emission body (§2: one body, «origin» only on the direct path)", () => {
  it("drawer: byte-for-byte the body page.tsx sent before D3, no «origin»", async () => {
    const { deps, calls, bodies } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(deps, drawer, values, { settings: settings() });
    expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe("/api/invoices");
    expect(calls[0].opts.method).toBe("POST");
    expect(bodies()[0]).toBe(DRAWER_BODY);
    expect(bodies()[0]).not.toContain("origin");
  });

  it("drawer after F.8: the captured body with the confirmed FVs", async () => {
    const { deps, bodies } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(deps, drawer, values, { settings: settings(), confirmedExternalMatches: ["FV-1-9"] });
    expect(bodies()[0]).toBe(DRAWER_BODY_F8);
  });

  it("direct = drawer + «origin»: \"direct\", same payload, byte for byte", async () => {
    const a = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const b = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(a.deps, drawer, values, { settings: settings() });
    await submitEmission(b.deps, direct, values, { settings: settings() });
    expect(b.bodies()[0]).toBe(`${a.bodies()[0].slice(0, -1)},"origin":"direct"}`);
  });

  it("direct after F.8 keeps «origin» (the re-send is still direct)", async () => {
    const { deps, bodies } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(deps, direct, values, { settings: settings(), confirmedExternalMatches: ["FV-1-9"] });
    expect(bodies()[0]).toBe(`${DRAWER_BODY_F8.slice(0, -1)},"origin":"direct"}`);
  });

  it("emissionBody is the function both paths use", () => {
    const body = emissionBody(direct, values, { x: 1 } as never);
    expect(Object.keys(body)).toEqual(["documentKey", "invoiceId", "consultationId", "expectedTotal", "payload", "netConfirmed", "history", "origin"]);
    expect(Object.keys(emissionBody(drawer, values, { x: 1 } as never))).not.toContain("origin");
  });

  // V2.3 — a row cached before V2.2 (or a draft) has no Provet invoice: nothing is sent, never a guessed id.
  it.each([
    ["no invoiceId", { invoiceId: undefined }],
    ["no consultationId", { consultationId: undefined }],
    ["a null invoiceId", { invoiceId: null }],
    ["a blank consultationId (V1.5: only null means a sale)", { consultationId: "  " }],
  ])("a detail with %s → not sent, no request", async (_l, over) => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const out = await submitEmission(deps, { ...drawer, detail: { ...detail, ...over } }, values, { settings: settings() });
    expect(calls).toHaveLength(0);
    expect(out.kind).toBe("failed");
    if (out.kind === "failed") expect(out.error.message).not.toMatch(/undefined|null/);
  });
});

// Plan V · V1.5 — a counter sale (`consultationId: null` on its row, D-2) is sent with that null: the server
// reads the sale by its invoice id and checks it is one (D-3). Only `null` means a sale; absent is refused above.
describe("V1.5 counter sale body", () => {
  it("sends consultationId null, the invoice number as key and the invoice id", async () => {
    const { deps, calls, bodies } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const out = await submitEmission(deps, { ...drawer, detail: { ...detail, consultationId: null, patientName: "—" } }, values, { settings: settings() });
    expect(out.kind).toBe("accepted");
    expect(calls).toHaveLength(1);
    const body = JSON.parse(bodies()[0]);
    expect([body.documentKey, body.invoiceId, body.consultationId]).toEqual(["11260000001", "18", null]);
    expect(Object.keys(body).slice(0, 3)).toEqual(["documentKey", "invoiceId", "consultationId"]);
  });
});

describe("Idempotency-Key and retries", () => {
  it("one key per submit, the same on all 5 retries", async () => {
    const busy = fail(503, "service_unavailable");
    const { deps, calls } = fakeDeps(busy, busy, busy, busy, busy, ok({ status: "Accepted", cufe: CUFE }));
    const run = submitEmission(deps, drawer, values, { settings: settings() });
    await vi.runAllTimersAsync();
    const out = await run;
    expect(out.kind).toBe("accepted");
    expect(calls).toHaveLength(6);
    expect(new Set(calls.map((c) => c.opts.idempotencyKey))).toEqual(new Set(["KEY1"]));
    expect(deps.onRetry).toHaveBeenCalledTimes(5);
    expect(deps.onRetry).toHaveBeenLastCalledWith(5);
  });

  it("a second submit gets a fresh key", async () => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(deps, drawer, values, { settings: settings() });
    await submitEmission(deps, drawer, values, { settings: settings() });
    expect(calls.map((c) => c.opts.idempotencyKey)).toEqual(["KEY1", "KEY2"]);
  });

  it("requests_limit is not retried by the browser (SERVER_RETRIED_CODES)", async () => {
    const { deps, calls } = fakeDeps(fail(429, "requests_limit"));
    const out = await submitEmission(deps, drawer, values, { settings: settings() });
    expect(calls).toHaveLength(1);
    expect(out.kind).toBe("failed");
  });
});

describe("outcome classification", () => {
  it("Accepted ⇒ accepted, with the server's history verdict", async () => {
    const { deps } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }, { history: { persisted: false } }));
    const out = await submitEmission(deps, drawer, values, { settings: settings() });
    expect(out.kind).toBe("accepted");
    if (out.kind !== "accepted") throw new Error();
    expect(out.response.cufe).toBe(CUFE);
  });

  it("no stamp yet ⇒ pending", async () => {
    const { deps } = fakeDeps(ok(null));
    expect((await submitEmission(deps, drawer, values, { settings: settings() })).kind).toBe("pending");
  });

  it("Rejected ⇒ rejected, with E-08's text and the DIAN detail", async () => {
    const { deps } = fakeDeps(ok({ status: "Rejected", errors: "Regla FAD06" }));
    const out = await submitEmission(deps, drawer, values, { settings: settings() });
    expect(out.kind).toBe("rejected");
    if (out.kind !== "rejected") throw new Error();
    expect(out.error).toMatchObject({ code: "rejected", detail: "Regla FAD06", retryable: false });
    expect(out.error.message).toBe("La DIAN rechazó la factura 2061. No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube.");
  });

  it("409 external_invoice_match ⇒ external_match with the server's FVs (nothing sent)", async () => {
    const matches = [{ name: "FV-1-9", date: "2026-11-15", total: 85000 }];
    const { deps } = fakeDeps({ ok: false, status: 409, data: { error: { code: "external_invoice_match", message: "Siigo ya tiene…", matches } } });
    const out = await submitEmission(deps, direct, values, { settings: settings() });
    expect(out).toEqual({ kind: "external_match", matches });
  });

  it("409 consultation_already_claimed ⇒ held (M.4), with the server's message", async () => {
    const { deps } = fakeDeps(fail(409, "consultation_already_claimed", "Otro puesto la está emitiendo."));
    const out = await submitEmission(deps, direct, values, { settings: settings() });
    expect(out.kind).toBe("held");
    if (out.kind !== "held") throw new Error();
    expect(out.error.code).toBe("consultation_already_claimed");
  });

  it("network failure ⇒ held, outcome unknown", async () => {
    const { deps } = fakeDeps(new TypeError("Failed to fetch"));
    const out = await submitEmission(deps, drawer, values, { settings: settings() });
    expect(out.kind).toBe("held");
    if (out.kind !== "held") throw new Error();
    expect(out.error.code).toBe(EMISSION_RESPONSE_LOST_CODE);
  });

  it("unreadable 2xx ⇒ lostResponseError (held), never a success", async () => {
    const { deps } = fakeDeps({ ok: true, status: 200, data: null });
    const out = await submitEmission(deps, drawer, values, { settings: settings() });
    expect(out.kind).toBe("held");
    if (out.kind !== "held") throw new Error();
    expect(out.error.code).toBe(EMISSION_RESPONSE_LOST_CODE);
  });

  it("5xx without the server's JSON ⇒ held", async () => {
    const { deps } = fakeDeps({ ok: false, status: 504, data: null });
    expect((await submitEmission(deps, drawer, values, { settings: settings() })).kind).toBe("held");
  });

  it("other 4xx ⇒ failed, with the server's code and message", async () => {
    const { deps } = fakeDeps(fail(409, "direct_emission_disabled", "La emisión directa está apagada. Use Revisar y facturar."));
    const out = await submitEmission(deps, direct, values, { settings: settings() });
    expect(out.kind).toBe("failed");
    if (out.kind !== "failed") throw new Error();
    expect(out.error.code).toBe("direct_emission_disabled");
  });
});

describe("nothing is sent", () => {
  it("gate closed ⇒ not_sent mode_not_confirmed, 0 requests", async () => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const out = await submitEmission(deps, direct, values, { settings: settings(CLOSED) });
    expect(calls).toHaveLength(0);
    expect(out.kind).toBe("not_sent");
    if (out.kind !== "not_sent") throw new Error();
    expect(out.error.code).toBe("mode_not_confirmed");
  });

  it("no detail ⇒ not_sent payload_not_built, 0 requests", async () => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const out = await submitEmission(deps, { ...drawer, detail: null }, values, { settings: settings() });
    expect(calls).toHaveLength(0);
    expect(out.kind).toBe("not_sent");
    if (out.kind !== "not_sent") throw new Error();
    expect(out.error.code).toBe("payload_not_built");
  });

  it("the mapper refusing (unmapped line) ⇒ failed, 0 requests", async () => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const out = await submitEmission(deps, drawer, values, { settings: { ...settings(), mapping: { ...mapping, items: [] } } });
    expect(calls).toHaveLength(0);
    expect(out.kind).toBe("failed");
  });
});

// Plan CE · CE3 — the «solo referencia» customer, only with the flag on and Siigo `found` with a name and an email.
describe("customerRef (CE3: existing customer ⇒ only the document)", () => {
  const FOUND = { status: "found" as const, name: "PEREZ GOMEZ MARIA JOSE", emails: ["siigo@correo.co"] };
  const REF_PAYLOAD = DRAWER_BODY.replace(/"customer":\{.*?\]\},"seller"/, '"customer":{"id_type":"13","identification":"123456789","branch_office":0,"contacts":[{"email":"siigo@correo.co"}]},"seller"');
  const REF_SNAPSHOT = '"formSnapshot":{"name":"PEREZ GOMEZ MARIA JOSE","personType":"Person","identificationType":"CC","identificationNumber":"123456789","email":"siigo@correo.co","phone":"3105550101","paymentMethod":"Efectivo","paidAmount":85000,"netConfirmed":false}';
  const REF_BODY = REF_PAYLOAD.replace(/"formSnapshot":\{.*?\},"patientName"/, `${REF_SNAPSHOT},"patientName"`);

  it("flag on + existing with email ⇒ exactly the variant; the rest of the body unchanged", async () => {
    const { deps, bodies } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(deps, drawer, values, { settings: settings(), customerRef: { enabled: true, siigo: FOUND } });
    expect(REF_BODY).not.toBe(DRAWER_BODY); // the fixtures really replaced something
    expect(bodies()[0]).toBe(REF_BODY);
    const sent = JSON.parse(bodies()[0]).payload;
    expect(siigoInvoicePayloadSchema.safeParse(sent).success).toBe(true);
  });

  it("builds without street, city, responsibility or names (the drawer stops asking for them)", async () => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const bare = { ...values, address: "", cityKey: undefined, fiscalResponsibility: undefined, firstName: "", lastName: "", name: "" };
    const out = await submitEmission(deps, drawer, bare, { settings: settings(), customerRef: { enabled: true, siigo: FOUND } });
    expect(out.kind).toBe("accepted");
    expect(JSON.stringify((calls[0].opts.body as { payload: unknown }).payload)).toBe(JSON.stringify(JSON.parse(REF_BODY).payload));
  });

  it("production: mail.send stays true through the variant's contact (10.13)", async () => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(deps, drawer, values, { settings: { ...settings(), mode: "production" }, customerRef: { enabled: true, siigo: FOUND } });
    const sent = (calls[0].opts.body as { payload: { customer: object; stamp: { send: boolean }; mail: { send: boolean } } }).payload;
    expect(sent.customer).not.toHaveProperty("person_type");
    expect([sent.stamp.send, sent.mail.send]).toEqual([true, true]);
    expect(siigoInvoicePayloadSchema.safeParse(sent).success).toBe(true);
  });

  it.each([
    ["no customerRef", undefined],
    ["flag off", { enabled: false, siigo: FOUND }],
    ["new", { enabled: true, siigo: { status: "not_found" as const } }],
    ["unconfirmed", { enabled: true, siigo: { status: "unavailable" as const } }],
    ["existing without email", { enabled: true, siigo: { ...FOUND, emails: [] } }],
  ])("%s ⇒ the body of today, byte for byte", async (_label, customerRef) => {
    const { deps, bodies } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    await submitEmission(deps, drawer, values, { settings: settings(), customerRef });
    expect(bodies()[0]).toBe(DRAWER_BODY);
  });

  it("without the variant an empty street still stops before any request (full body, 9.10)", async () => {
    const { deps, calls } = fakeDeps(ok({ status: "Accepted", cufe: CUFE }));
    const out = await submitEmission(deps, drawer, { ...values, address: "" }, { settings: settings(), customerRef: { enabled: true, siigo: { status: "not_found" } } });
    expect(calls).toHaveLength(0);
    expect(out.kind).toBe("failed");
  });
});

describe("emissionToast (E-13)", () => {
  it("accepted: number, client, value", () => {
    expect(emissionToast({ kind: "accepted", number: "2061" }, detail)).toEqual({ tone: "ok", title: "Factura 2061 emitida.", detail: "María José Pérez Gómez · $ 85.000 · aceptada por la DIAN" });
  });
  it("pending: waiting for the DIAN", () => {
    expect(emissionToast({ kind: "pending", number: "2061" }, detail)).toEqual({ tone: "warn", title: "Factura enviada, esperando a la DIAN.", detail: "No hay que hacer nada." });
  });
});

describe("gateRefusal (checked by the hook before any state changes)", () => {
  it("open gate ⇒ null; closed ⇒ not_sent mode_not_confirmed", () => {
    expect(gateRefusal(settings())).toBeNull();
    expect(gateRefusal(settings(CLOSED))).toMatchObject({ kind: "not_sent", error: { code: "mode_not_confirmed", severity: "warning" } });
  });
});
