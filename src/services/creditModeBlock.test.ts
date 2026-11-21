import { describe, it, expect, vi } from "vitest";
import {
  assertCreditNoteAllowedByPaymentMode,
  assertSiigoSignalAllowsCreditNote,
  CreditModeInvoiceError,
  parseSiigoSignalContext,
} from "@/services/creditModeBlock";
import type { Queryable } from "@/services/db";

/**
 * P4/A2 T4 (`docs/PLAN_A2_FACTURA_CREDITO.md` §5) — the credit-note block of
 * an invoice issued on credit. Signal 2 (`invoices.payment_mode`, read inside
 * the claim's transaction) is fail-closed: only `'contado'` goes on.
 */
function clientWith(result: { rowCount: number; rows: unknown[] } | Error): Queryable & { query: ReturnType<typeof vi.fn> } {
  const query = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
  return { query } as unknown as Queryable & { query: ReturnType<typeof vi.fn> };
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
    return null;
  } catch (err) {
    return err;
  }
}

describe("assertCreditNoteAllowedByPaymentMode (signal 2, plan §5 table)", () => {
  it("'contado' → goes on, reading the invoice's own row on the caller's client", async () => {
    const client = clientWith({ rowCount: 1, rows: [{ payment_mode: "contado" }] });
    await expect(assertCreditNoteAllowedByPaymentMode(client, "INV-1")).resolves.toBeUndefined();
    const [sql, params] = client.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/SELECT payment_mode FROM invoices WHERE invoice_id = \$1/);
    expect(params).toEqual(["INV-1"]);
  });

  it.each([
    ["'credito'", { rowCount: 1, rows: [{ payment_mode: "credito" }] }, "credit", "credit_mode_invoice"],
    ["NULL", { rowCount: 1, rows: [{ payment_mode: null }] }, "unknown", "credit_mode_unknown"],
    ["no row", { rowCount: 0, rows: [] }, "unknown", "credit_mode_unknown"],
    ["a value outside the enum", { rowCount: 1, rows: [{ payment_mode: "Contado" }] }, "unknown", "credit_mode_unknown"],
  ])("%s → CreditModeInvoiceError(%s)", async (_label, result, reason, code) => {
    const err = await caught(assertCreditNoteAllowedByPaymentMode(clientWith(result), "INV-1"));
    expect(err).toBeInstanceOf(CreditModeInvoiceError);
    expect((err as CreditModeInvoiceError).reason).toBe(reason);
    expect((err as CreditModeInvoiceError).code).toBe(code);
    expect((err as CreditModeInvoiceError).message).toMatch(/Anúlela en Siigo Nube con el área que corresponde/);
    expect((err as CreditModeInvoiceError).message).toMatch(/No se envió nada\.$/);
  });

  it("a database error propagates as itself (503 as today), never as a block", async () => {
    const dbErr = new Error("connection terminated");
    const err = await caught(assertCreditNoteAllowedByPaymentMode(clientWith(dbErr), "INV-1"));
    expect(err).toBe(dbErr);
  });

  it("the messages are the plan's §5 texts", () => {
    expect(new CreditModeInvoiceError("credit").message).toBe(
      "Esta factura se emitió a crédito y tiene (o tendrá) un recibo de abono en Siigo. Anúlela en Siigo Nube con el área que corresponde. No se envió nada.",
    );
    expect(new CreditModeInvoiceError("unknown").message).toBe(
      "No se pudo confirmar cómo se emitió esta factura. Anúlela en Siigo Nube con el área que corresponde, o pida al área que corresponde reparar el historial. No se envió nada.",
    );
  });
});

describe("assertSiigoSignalAllowsCreditNote (signal 1, full annulment)", () => {
  const ctx = (over: Partial<ReturnType<typeof parseSiigoSignalContext>> = {}) => ({
    paymentTypes: [{ id: 5636, due_date: false }, { id: 2927, due_date: true }],
    creditPaymentTypeId: null,
    ...over,
  });

  it("a payment whose catalog form has a due date → CreditModeInvoiceError('credit')", () => {
    expect(() => assertSiigoSignalAllowsCreditNote({ payments: [{ id: 2927, value: 100 }] }, ctx())).toThrow(CreditModeInvoiceError);
  });

  it("the configured credit form → blocked even without the catalog", () => {
    let err: unknown;
    try {
      assertSiigoSignalAllowsCreditNote({ payments: [{ id: 7001, value: 100 }] }, ctx({ paymentTypes: null, creditPaymentTypeId: 7001 }));
    } catch (e) {
      err = e;
    }
    expect((err as CreditModeInvoiceError).reason).toBe("credit");
  });

  it.each([
    ["contado form", { payments: [{ id: 5636, value: 100 }] }, ctx()],
    ["form missing from the catalog (unknown is signal 2's call)", { payments: [{ id: 9999, value: 100 }] }, ctx()],
    ["catalog not synced", { payments: [{ id: 2927, value: 100 }] }, ctx({ paymentTypes: null })],
    ["unreadable payments", { payments: "x" }, ctx()],
    ["no payments", {}, ctx()],
  ])("%s → goes on (only 'credito' blocks here)", (_label, source, context) => {
    expect(() => assertSiigoSignalAllowsCreditNote(source, context)).not.toThrow();
  });
});

describe("parseSiigoSignalContext", () => {
  it("reads the configured credit form and the synced catalog", () => {
    expect(
      parseSiigoSignalContext({
        credit_payment_type_id: 7001,
        payment_types: [{ id: 2927, name: "Crédito", type: "Cartera", active: true, due_date: true }],
      }),
    ).toEqual({ paymentTypes: [{ id: 2927, name: "Crédito", type: "Cartera", active: true, due_date: true }], creditPaymentTypeId: 7001 });
  });

  it("no catalog row (not synced) → paymentTypes null, silently", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseSiigoSignalContext({ credit_payment_type_id: null, payment_types: null })).toEqual({ paymentTypes: null, creditPaymentTypeId: null });
    expect(parseSiigoSignalContext({})).toEqual({ paymentTypes: null, creditPaymentTypeId: null });
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("a corrupt catalog → paymentTypes null, logged (signal 2 still decides)", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(parseSiigoSignalContext({ credit_payment_type_id: null, payment_types: [{ id: "x" }] }).paymentTypes).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("a stored credit form that is not a valid id throws (→ 503 settings), never ignored", () => {
    expect(() => parseSiigoSignalContext({ credit_payment_type_id: -3, payment_types: null })).toThrow();
  });
});
