import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, provetClientRawSchema, provetPhoneNumberRawSchema } from "@/schemas/provetApi";
import { buildCounterSaleQueue, CounterSaleMappingError } from "./counterSaleToQueue";
import { DocumentKeyError, assertEmittableKey } from "./documentKey";

/**
 * V1.3 (docs/PLAN_VENTAS_MOSTRADOR.md) — venta de mostrador → fila de cola.
 *
 * Los montos NO son las 6 ventas reales de la clínica ($174.100): esos datos no
 * están en el repo (la salida de `medir-mostrador` queda fuera de git) y no se
 * inventan. Las fixtures reproducen las FORMAS medidas: `consultation: null`,
 * `countersale: true` (H-2), número de 11 dígitos (H-3), 1–6 filas con
 * Σ `sum_total` = `total_with_vat` (H-4) y el ítem `504` a $0 (H-11).
 * Todo pasa por los esquemas Zod reales, como llega desde `fetchCounterSales`.
 */
const B = "https://api.provet.test/api/0.1";

const inv = (id: string, over: Record<string, unknown> = {}) =>
  provetInvoiceRawSchema.parse({
    id, url: `${B}/invoice/${id}/`, status: "3", total: 0, total_vat: 0, total_with_vat: 0,
    consultation: null, credit_note: false, countersale: true, original_consultation: null,
    client: `${B}/client/9${id}/`, invoice_number: `1126000${id.padStart(4, "0")}`,
    invoice_date: "2026-11-19T15:00:00Z", modified: "2026-11-19T15:05:00Z", ...over,
  });
const row = (invoiceId: string, item: string, sum_total: number, over: Record<string, unknown> = {}) =>
  provetInvoiceRowRawSchema.parse({
    url: `${B}/invoicerow/${invoiceId}${item}/`, invoice: `${B}/invoice/${invoiceId}/`,
    item: `${B}/item/${item}/`, name: `Ítem ${item}`, quantity: 1, price: sum_total, sum_total, ...over,
  });
const client = (id: string, over: Record<string, unknown> = {}) =>
  provetClientRawSchema.parse({
    id, url: `${B}/client/${id}/`, firstname: "Ana", lastname: "Pérez", organization_name: "",
    customer_type: null, id_number: "1020304050", vat_number: null, email: " ana@example.com ",
    street_address: "Calle 1", city: "Bogotá", ...over,
  });
const phone = (clientId: string, number: string, type_code: number, secondary = false) =>
  provetPhoneNumberRawSchema.parse({
    id: `${clientId}${number}`, client: `${B}/client/${clientId}/`, type_code, phone_number: ` ${number} `,
    is_secondary_owners_phone_number: secondary,
  });

const empty = { finalized: [], drafts: [], clients: [], phones: [], rows: [] };

describe("buildCounterSaleQueue — clave y estado", () => {
  it("una venta Finalized usa su número de factura verbatim como id; sin consulta; con el id de factura (D-1/D-2)", () => {
    const [r] = buildCounterSaleQueue({ ...empty, finalized: [inv("41", { invoice_number: "01126000041" })] });
    expect(r.id).toBe("01126000041");
    expect(assertEmittableKey(r.id)).toBe("01126000041");
    expect(r.consultationId).toBeNull();
    expect(r.invoiceId).toBe("41");
    expect(r.provetStatus).toBe("closed");
  });

  it("finalizedAt = invoice_date (instante UTC) y createdAt también sale de invoice_date", () => {
    const [r] = buildCounterSaleQueue({ ...empty, finalized: [inv("1", { invoice_date: "2026-11-19T10:30:00-05:00" })] });
    expect(r.finalizedAt).toBe("2026-11-19T15:30:00.000Z");
    expect(r.createdAt.toISOString()).toBe("2026-11-19T15:30:00.000Z");
  });

  it("un borrador lleva `borrador-<id>`, queda pendiente, sin finalizedAt, y nunca es emitible", () => {
    const [r] = buildCounterSaleQueue({
      ...empty,
      drafts: [inv("77", { status: "0", invoice_number: null, invoice_date: null, modified: "2026-11-18T12:00:00Z" })],
    });
    expect(r.id).toBe("borrador-77");
    expect(r.provetStatus).toBe("pending");
    expect(r.finalizedAt).toBeNull();
    expect(r.createdAt.toISOString()).toBe("2026-11-18T12:00:00.000Z");
    expect(() => assertEmittableKey(r.id)).toThrow(DocumentKeyError);
  });

  it("una Finalized con número que no es de 11 dígitos falla en voz alta (no cae al id)", () => {
    expect(() => buildCounterSaleQueue({ ...empty, finalized: [inv("1", { invoice_number: null })] })).toThrow(DocumentKeyError);
    expect(() => buildCounterSaleQueue({ ...empty, finalized: [inv("1", { invoice_number: "1126" })] })).toThrow(DocumentKeyError);
  });

  it("sin fecha utilizable (ni invoice_date ni modified) falla en voz alta, nombrando la factura", () => {
    const bad = inv("5", { status: "0", invoice_number: null, invoice_date: null, modified: null });
    expect(() => buildCounterSaleQueue({ ...empty, drafts: [bad] })).toThrow(CounterSaleMappingError);
    expect(() => buildCounterSaleQueue({ ...empty, drafts: [bad] })).toThrow(/factura 5 de Provet/);
    const garbage = inv("6", { invoice_date: "no es fecha", modified: null });
    expect(() => buildCounterSaleQueue({ ...empty, finalized: [garbage] })).toThrow(CounterSaleMappingError);
  });

  it("orden: primero las Finalized, luego los borradores, cada grupo en el orden de llegada", () => {
    const out = buildCounterSaleQueue({
      ...empty,
      finalized: [inv("2"), inv("1")],
      drafts: [inv("9", { status: "0", invoice_number: null })],
    });
    expect(out.map((r) => r.invoiceId)).toEqual(["2", "1", "9"]);
  });
});

describe("buildCounterSaleQueue — ítems y total", () => {
  it("`sum_total` verbatim, nunca cantidad × precio; código del ítem de Provet", () => {
    const [r] = buildCounterSaleQueue({
      ...empty,
      finalized: [inv("1", { total_with_vat: 37133.33 })],
      rows: [row("1", "311", 37133.33, { quantity: 3, price: 9999 })],
    });
    expect(r.items).toEqual([{ code: "311", name: "Ítem 311", quantity: 3, lineTotal: 37133.33 }]);
    expect(r.total).toBe(37133.33);
    expect(r.totalMismatch).toBeNull();
  });

  it("ninguna fila se descarta en silencio: la de $0 (ítem 504) y una negativa se conservan", () => {
    const [r] = buildCounterSaleQueue({
      ...empty,
      finalized: [inv("1", { total_with_vat: 45000 })],
      rows: [row("1", "100", 50000), row("1", "504", 0), row("1", "200", -5000)],
    });
    expect(r.items.map((i) => [i.code, i.lineTotal])).toEqual([["100", 50000], ["504", 0], ["200", -5000]]);
    expect(r.totalMismatch).toBeNull();
  });

  it("una fila sin cantidad se muestra como 1 unidad; el monto sigue siendo `sum_total`", () => {
    const [r] = buildCounterSaleQueue({
      ...empty,
      finalized: [inv("1", { total_with_vat: 1200 })],
      rows: [row("1", "100", 1200, { quantity: null })],
    });
    expect(r.items[0]).toMatchObject({ quantity: 1, lineTotal: 1200 });
  });

  it("total = `total_with_vat`, nunca `total` (sin IVA); si falta, 0 y la fila queda en desacuerdo (C-11)", () => {
    const [ok] = buildCounterSaleQueue({
      ...empty, finalized: [inv("1", { total: 1000, total_with_vat: 1190 })], rows: [row("1", "100", 1190)],
    });
    expect(ok.total).toBe(1190);
    const [missing] = buildCounterSaleQueue({
      ...empty, finalized: [inv("1", { total: 1000, total_with_vat: null })], rows: [row("1", "100", 1190)],
    });
    expect(missing.total).toBe(0);
    expect(missing.totalMismatch).toEqual({ expectedTotal: 0, itemsTotal: 1190, deltaCents: 119000 });
  });

  it("encabezado y filas que no cuadran ⇒ `totalMismatch` con el delta", () => {
    const [r] = buildCounterSaleQueue({
      ...empty, finalized: [inv("1", { total_with_vat: 20000 })], rows: [row("1", "100", 19000)],
    });
    expect(r.totalMismatch).toEqual({ expectedTotal: 20000, itemsTotal: 19000, deltaCents: -100000 });
    expect(r.fullyReversed).toBe(false);
  });

  it("solo «Control y corte de puntos» a $0 con total $0: sin desacuerdo (va a «Sin cobro» por la regla existente)", () => {
    const [r] = buildCounterSaleQueue({
      ...empty, finalized: [inv("1", { total_with_vat: 0 })], rows: [row("1", "504", 0, { name: "CONTROL Y CORTE DE PUNTOS" })],
    });
    expect(r.total).toBe(0);
    expect(r.items).toHaveLength(1);
    expect(r.totalMismatch).toBeNull();
  });

  it("cada fila va a SU venta (unión por id de factura); una fila de otra factura no se une", () => {
    const out = buildCounterSaleQueue({
      ...empty,
      finalized: [inv("1", { total_with_vat: 100 }), inv("2", { total_with_vat: 250 })],
      rows: [row("2", "201", 200), row("1", "101", 100), row("2", "202", 50), row("3", "301", 999)],
    });
    expect(out[0].items.map((i) => i.code)).toEqual(["101"]);
    expect(out[1].items.map((i) => i.code)).toEqual(["201", "202"]);
  });

  it("también une por el id cuando la factura no trae URL", () => {
    const [r] = buildCounterSaleQueue({
      ...empty, finalized: [inv("8", { url: null, total_with_vat: 10 })], rows: [row("8", "100", 10)],
    });
    expect(r.invoiceId).toBe("8");
    expect(r.items).toHaveLength(1);
  });

  it("Σ filas = 0 con encabezado distinto de 0 ⇒ `fullyReversed`, sin desacuerdo (C-16)", () => {
    const [r] = buildCounterSaleQueue({
      ...empty, finalized: [inv("1", { total_with_vat: 5000 })], rows: [row("1", "100", 5000), row("1", "100", -5000)],
    });
    expect(r.fullyReversed).toBe(true);
    expect(r.totalMismatch).toBeNull();
  });

  it("seis ventas de 1–6 filas (formas medidas, montos sintéticos): cada una cuadra con su encabezado", () => {
    const sales = [1, 2, 3, 4, 5, 6].map((n) => {
      const lines = Array.from({ length: n }, (_, k) => 1000 * (k + 1) + n * 0.5);
      const total = lines.reduce((a, b) => a + b, 0);
      return { invoice: inv(String(n), { total_with_vat: total }), rows: lines.map((v, k) => row(String(n), `${n}${k}`, v)) };
    });
    const out = buildCounterSaleQueue({ ...empty, finalized: sales.map((s) => s.invoice), rows: sales.flatMap((s) => s.rows) });
    expect(out).toHaveLength(6);
    out.forEach((r, i) => {
      expect(r.items).toHaveLength(i + 1);
      expect(r.totalMismatch).toBeNull();
      expect(r.items.map((it) => it.lineTotal)).toEqual(sales[i].rows.map((x) => x.sum_total));
    });
  });
});

describe("buildCounterSaleQueue — cliente y paciente", () => {
  it("sin paciente: «—» (una venta de mostrador no tiene paciente; nunca «Paciente desconocido»)", () => {
    const [r] = buildCounterSaleQueue({ ...empty, finalized: [inv("1")] });
    expect(r.patientName).toBe("—");
  });

  it("datos del cliente con las mismas reglas que una consulta (nombre, documento, tipo, correo, teléfono móvil primario)", () => {
    const [r] = buildCounterSaleQueue({
      ...empty,
      finalized: [inv("1", { client: `${B}/client/50/` })],
      clients: [client("50")],
      phones: [phone("50", "6011234567", 0), phone("50", "3009998877", 1, true), phone("50", "3001112233", 1)],
    });
    expect(r.clientId).toBe(`${B}/client/50/`);
    expect(r.clientName).toBe("Ana Pérez");
    expect(r.clientDoc).toBe("1020304050");
    expect(r.identificationType).toBe("CC");
    expect(r.identificationNumber).toBe("1020304050");
    expect(r.email).toBe("ana@example.com");
    expect(r.phone).toBe("3001112233");
    expect(r.customer).toEqual({ firstName: "Ana", lastName: "Pérez", organizationName: "", customerType: null, street: "Calle 1", city: "Bogotá" });
  });

  it("empresa ⇒ NIT y nombre de la organización", () => {
    const [r] = buildCounterSaleQueue({
      ...empty,
      finalized: [inv("1", { client: `${B}/client/60/` })],
      clients: [client("60", { organization_name: "Granja SAS", id_number: null, vat_number: "900123456" })],
    });
    expect(r.clientName).toBe("Granja SAS");
    expect(r.identificationType).toBe("NIT");
    expect(r.identificationNumber).toBe("900123456");
  });

  it("cliente no leído ⇒ «Cliente desconocido», sin `customer`, documento vacío (la emisión lo bloquea por nombre)", () => {
    const [r] = buildCounterSaleQueue({ ...empty, finalized: [inv("1", { client: null })] });
    expect(r.clientId).toBe("");
    expect(r.clientName).toBe("Cliente desconocido");
    expect(r.clientDoc).toBe("—");
    expect(r.identificationNumber).toBe("");
    expect(r.customer).toBeUndefined();
    expect(r.phone).toBe("");
  });

  it("no inventa estados: método de pago «Pendiente», sin NC de Provet aún (V8.5), sin estado de servidor", () => {
    const [r] = buildCounterSaleQueue({ ...empty, finalized: [inv("1")] });
    expect(r.paymentMethod).toBe("Pendiente");
    expect(r.hasCreditNote).toBe(false);
    expect(r.queueState).toBeUndefined();
    expect(r.externalMatch).toBeUndefined();
  });

  it("es pura: no muta la entrada y repite el mismo resultado", () => {
    const input = { ...empty, finalized: [inv("1", { total_with_vat: 10 })], rows: [row("1", "100", 10)], clients: [client("91")] };
    const snapshot = JSON.stringify(input);
    const a = buildCounterSaleQueue(input);
    const b = buildCounterSaleQueue(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(a).toEqual(b);
  });

  it("sin ventas ⇒ lista vacía", () => {
    expect(buildCounterSaleQueue(empty)).toEqual([]);
  });
});
