import { describe, expect, it } from "vitest";
import { consultationRowRef, invoicesByConsultation } from "./queueRowKey";
import { DocumentKeyError } from "./documentKey";
import type { ProvetInvoiceRaw } from "@/schemas/provetApi";

// Plan V, V2.2 — `row.id` of a consultation row is the number of its Finalized invoice (D-1); D-2 keeps
// `consultationId` and `invoiceId` apart. Numbers are made up but shaped like the measured ones (H-3).
const N1 = "11260000101";
const N2 = "11260000102";

const inv = (over: Partial<ProvetInvoiceRaw> = {}): ProvetInvoiceRaw => ({
  id: "501", url: "https://api.provet.test/invoice/501/", status: "3", total: 100, total_vat: 19, total_with_vat: 119,
  consultation: "https://api.provet.test/consultation/17219/", credit_note: false, countersale: false, original_consultation: null,
  client: "https://api.provet.test/client/9/", invoice_number: N1, ...over,
});

const ref = (invoices: ProvetInvoiceRaw[], cid = "17219") => consultationRowRef(cid, invoicesByConsultation(invoices).get(cid));

describe("consultationRowRef — clave de la fila de una consulta (V2.2)", () => {
  it("Finalized ⇒ `id` = número de factura; consulta e id de factura aparte (D-2)", () => {
    expect(ref([inv()])).toEqual({ id: N1, consultationId: "17219", invoiceId: "501" });
  });

  it("el número se toma tal cual (sin recortes)", () => {
    expect(ref([inv({ invoice_number: "01260000101" })]).id).toBe("01260000101");
  });

  it("sin factura en Provet ⇒ `consulta-<id>`, sin id de factura", () => {
    expect(ref([])).toEqual({ id: "consulta-17219", consultationId: "17219", invoiceId: null });
  });

  it("un borrador ⇒ `borrador-<id de factura>`", () => {
    expect(ref([inv({ status: "0", invoice_number: null })])).toEqual({ id: "borrador-501", consultationId: "17219", invoiceId: "501" });
  });

  it.each([["1"], ["2"], ["4"]])("estado %s (no finalizada) ⇒ `borrador-<id>`, solo para mostrarse", (status) => {
    expect(ref([inv({ status })]).id).toBe("borrador-501");
  });

  it("Voided (99) no cuenta: con otra Finalized gana el número de esa", () => {
    const voided = inv({ id: "500", url: "https://api.provet.test/invoice/500/", status: "99", invoice_number: N2 });
    expect(ref([voided, inv()])).toEqual({ id: N1, consultationId: "17219", invoiceId: "501" });
    expect(ref([inv(), voided])).toEqual({ id: N1, consultationId: "17219", invoiceId: "501" });
  });

  it("solo Voided ⇒ `consulta-<id>`", () => {
    expect(ref([inv({ status: "99" })]).id).toBe("consulta-17219");
  });

  it("una NC de Provet (consultation null) no es la factura de la consulta", () => {
    const cn = inv({ id: "600", url: null, consultation: null, credit_note: true, original_consultation: "17219", invoice_number: N2 });
    expect(ref([cn, inv()]).id).toBe(N1);
    expect(ref([cn]).id).toBe("consulta-17219");
  });

  it("defensa: una NC con `consultation` poblado tampoco cuenta", () => {
    const cn = inv({ id: "600", credit_note: true, invoice_number: N2 });
    expect(ref([inv(), cn]).id).toBe(N1);
  });

  it("Finalized + borrador ⇒ el número de la Finalized (el borrador no es una venta)", () => {
    const draft = inv({ id: "502", url: "https://api.provet.test/invoice/502/", status: "0", invoice_number: null });
    expect(ref([draft, inv()]).id).toBe(N1);
  });

  it("dos no finalizadas ⇒ `consulta-<id>`: no se elige una", () => {
    const a = inv({ id: "502", url: null, status: "0", invoice_number: null });
    const b = inv({ id: "503", url: null, status: "2", invoice_number: null });
    expect(ref([a, b])).toEqual({ id: "consulta-17219", consultationId: "17219", invoiceId: null });
  });

  it("dos Finalized ⇒ falla en voz alta con los dos números (V2.1: 0 casos; nunca elige una)", () => {
    const second = inv({ id: "502", url: "https://api.provet.test/invoice/502/", invoice_number: N2 });
    expect(() => ref([inv(), second])).toThrow(DocumentKeyError);
    expect(() => ref([inv(), second])).toThrow(new RegExp(`consulta 17219.*${N1}.*${N2}`));
  });

  it("Finalized con número mal formado ⇒ falla (nunca cae al id de consulta)", () => {
    expect(() => ref([inv({ invoice_number: "17219" })])).toThrow(DocumentKeyError);
    expect(() => ref([inv({ invoice_number: null })])).toThrow(DocumentKeyError);
  });

  it("id de factura sin URL ⇒ se usa `id`", () => {
    expect(ref([inv({ url: null, status: "0" })])).toEqual({ id: "borrador-501", consultationId: "17219", invoiceId: "501" });
  });
});

describe("invoicesByConsultation", () => {
  it("agrupa por consulta (URL o id) y conserva el orden de llegada", () => {
    const a = inv({ id: "1", url: null });
    const b = inv({ id: "2", url: null, consultation: "17219" });
    const c = inv({ id: "3", url: null, consultation: "17220" });
    const d = inv({ id: "4", url: null, consultation: null, credit_note: true, original_consultation: "17219" });
    const map = invoicesByConsultation([a, b, c, d]);
    expect(map.get("17219")).toEqual([a, b]);
    expect(map.get("17220")).toEqual([c]);
    expect(map.size).toBe(2);
  });
});
