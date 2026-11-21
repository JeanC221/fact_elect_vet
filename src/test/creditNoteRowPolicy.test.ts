import { describe, it, expect, vi } from "vitest";
import { creditNoteRowPolicy, normalizeInvoicePaymentMode, type CreditNoteRowPolicy } from "@/mappers/creditNoteRowPolicy";
import type { CreditNoteQueueState } from "@/mappers/creditNoteQueue";
import { assertCreditNoteAllowedByPaymentMode, CreditModeInvoiceError } from "@/services/creditModeBlock";
import type { Queryable } from "@/services/db";

/**
 * Plan NP · NP1 (`docs/PLAN_NC_SEGUN_MODO_PAGO.md` §2.2, §10, §11) — one rule per row of the «Notas crédito» tab,
 * shared by the screen and the server. The mode is the one stored on THE INVOICE (`invoices.payment_mode`), never the selector.
 */
type Expected = Pick<CreditNoteRowPolicy, "emit" | "goToInvoice" | "markOutside" | "modeBlock" | "label" | "note">;
const CREDIT_NOTE_CREDIT =
  "Esta factura se emitió a crédito y tiene (o tendrá) un recibo de abono en Siigo. La nota crédito se hace en Siigo Nube con el área que corresponde.";
const CREDIT_NOTE_UNKNOWN =
  "No se pudo confirmar cómo se emitió esta factura. Haga la nota crédito en Siigo Nube con el área que corresponde, o pida al área que corresponde reparar el historial.";
const ANNUL_CREDIT = "A crédito: anúlela en Siigo Nube con el área que corresponde.";
const ANNUL_UNKNOWN = "Forma de pago sin confirmar: anúlela en Siigo Nube con el área que corresponde.";
const MESSAGE = "mensaje del servidor";

const off = { emit: false, goToInvoice: false, markOutside: false, modeBlock: null } as const;

const TABLE: Array<[string, CreditNoteQueueState, unknown, Expected]> = [
  ["contado · lista", "ready", "contado", { ...off, emit: true, label: "Lista para emitir", note: null }],
  ["contado · devolución total", "full_reversal", "contado", { ...off, goToInvoice: true, label: "Es devolución total", note: MESSAGE }],
  ["crédito · lista", "ready", "credito", { ...off, markOutside: true, modeBlock: "credit", label: "Factura a crédito", note: CREDIT_NOTE_CREDIT }],
  ["crédito · devolución total", "full_reversal", "credito", { ...off, markOutside: true, modeBlock: "credit", label: "Factura a crédito", note: ANNUL_CREDIT }],
  ["NULL · lista", "ready", null, { ...off, markOutside: true, modeBlock: "unknown", label: "Forma de pago sin confirmar", note: CREDIT_NOTE_UNKNOWN }],
  ["sin fila · lista", "ready", undefined, { ...off, markOutside: true, modeBlock: "unknown", label: "Forma de pago sin confirmar", note: CREDIT_NOTE_UNKNOWN }],
  ["fuera del enum · lista", "ready", "CONTADO", { ...off, markOutside: true, modeBlock: "unknown", label: "Forma de pago sin confirmar", note: CREDIT_NOTE_UNKNOWN }],
  ["NULL · devolución total", "full_reversal", null, { ...off, markOutside: true, modeBlock: "unknown", label: "Forma de pago sin confirmar", note: ANNUL_UNKNOWN }],
  ["outside_app", "outside_app", undefined, { ...off, markOutside: true, label: "Hacer en Siigo Nube", note: "Se facturó antes de usar la app." }],
  ["needs_invoice", "needs_invoice", undefined, { ...off, label: "Falta la factura", note: MESSAGE }],
];

const UNCHANGED: Array<[CreditNoteQueueState, string]> = [
  ["in_progress", "Emisión en curso"],
  ["unknown", "Resultado incierto"],
  ["rejected", "Rechazada por la DIAN"],
  ["invoice_blocked", "Factura bloqueada"],
  ["invalid", "Revisar en Provet"],
];

describe("creditNoteRowPolicy — tabla §2.2 con las decisiones de §10", () => {
  it.each(TABLE)("%s", (_name, state, invoicePaymentMode, expected) => {
    const policy = creditNoteRowPolicy({ state, message: MESSAGE, invoicePaymentMode });
    expect(policy).toEqual({ ...expected, closedByMark: false });
  });

  it.each(UNCHANGED)("%s: sin acciones ni marca, en cualquier modo", (state, label) => {
    for (const mode of ["contado", "credito", null, undefined]) {
      expect(creditNoteRowPolicy({ state, message: MESSAGE, invoicePaymentMode: mode, outsideMarked: true })).toEqual({
        ...off,
        closedByMark: false,
        label,
        note: MESSAGE,
      });
    }
  });

  it("el modo de la factura solo cuenta en «lista» y «devolución total»: outside_app y needs_invoice lo ignoran", () => {
    for (const mode of ["contado", "credito", null]) {
      expect(creditNoteRowPolicy({ state: "outside_app", message: MESSAGE, invoicePaymentMode: mode }).markOutside).toBe(true);
      expect(creditNoteRowPolicy({ state: "needs_invoice", message: MESSAGE, invoicePaymentMode: mode }).markOutside).toBe(false);
      expect(creditNoteRowPolicy({ state: "outside_app", message: MESSAGE, invoicePaymentMode: mode }).modeBlock).toBeNull();
    }
  });
});

describe("creditNoteRowPolicy — la marca «Ya la hice en Siigo» (§2.2, requisito de seguridad)", () => {
  it.each<[CreditNoteQueueState, unknown]>([
    ["ready", "credito"],
    ["full_reversal", "credito"],
    ["ready", null],
    ["full_reversal", undefined],
    ["outside_app", undefined],
  ])("cierra la fila en %s / %s", (state, invoicePaymentMode) => {
    const policy = creditNoteRowPolicy({ state, message: MESSAGE, invoicePaymentMode, outsideMarked: true });
    expect(policy.closedByMark).toBe(true);
    expect(policy.emit).toBe(false);
  });

  it.each<[CreditNoteQueueState, unknown]>([
    ["ready", "contado"],
    ["full_reversal", "contado"],
    ["needs_invoice", undefined],
    ["in_progress", "credito"],
  ])("se ignora en %s / %s: la app sí la maneja (o no está cerrada)", (state, invoicePaymentMode) => {
    const marked = creditNoteRowPolicy({ state, message: MESSAGE, invoicePaymentMode, outsideMarked: true });
    const plain = creditNoteRowPolicy({ state, message: MESSAGE, invoicePaymentMode });
    expect(marked).toEqual(plain);
  });

  it("sin marca, nunca cerrada", () => {
    expect(creditNoteRowPolicy({ state: "ready", message: MESSAGE, invoicePaymentMode: "credito", outsideMarked: false }).closedByMark).toBe(false);
  });
});

describe("normalizeInvoicePaymentMode — solo los valores exactos del enum", () => {
  it.each<[unknown, string]>([
    ["contado", "contado"],
    ["credito", "credito"],
    [null, "unknown"],
    [undefined, "unknown"],
    ["", "unknown"],
    ["Contado", "unknown"],
    ["crédito", "unknown"],
    [0, "unknown"],
  ])("%j ⇒ %s", (raw, expected) => {
    expect(normalizeInvoicePaymentMode(raw)).toBe(expected);
  });
});

describe("contrato con creditModeBlock: la pantalla ofrece «Emitir» solo donde el servidor emite", () => {
  const clientReturning = (rows: unknown[]): Queryable => ({ query: vi.fn(async () => ({ rowCount: rows.length, rows })) }) as unknown as Queryable;
  const cases: Array<[string, unknown[]]> = [
    ["contado", [{ payment_mode: "contado" }]],
    ["credito", [{ payment_mode: "credito" }]],
    ["NULL", [{ payment_mode: null }]],
    ["sin fila", []],
    ["fuera del enum", [{ payment_mode: "CONTADO" }]],
    ["número", [{ payment_mode: 1 }]],
  ];

  it.each(cases)("%s", async (_name, rows) => {
    let serverAllows = true;
    try {
      await assertCreditNoteAllowedByPaymentMode(clientReturning(rows), "guid");
    } catch (err) {
      expect(err).toBeInstanceOf(CreditModeInvoiceError);
      serverAllows = false;
    }
    const mode = (rows[0] as { payment_mode?: unknown } | undefined)?.payment_mode;
    for (const state of ["ready", "full_reversal"] as const) {
      const policy = creditNoteRowPolicy({ state, message: MESSAGE, invoicePaymentMode: mode });
      expect(policy.emit || policy.goToInvoice).toBe(serverAllows);
      expect(policy.markOutside).toBe(!serverAllows);
    }
  });
});
