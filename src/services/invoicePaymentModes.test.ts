import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * NP2 (`docs/PLAN_NC_SEGUN_MODO_PAGO.md` §13) — the two reads the credit-note queue needs: the stored mode of the
 * queue's invoices (one `ANY($1)` query) and today's selector. A database error is a typed error (→ 503 in the
 * route), never «no rows» read as contado.
 */
const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock }) }));

import {
  queueInvoiceIds,
  readInvoicePaymentModes,
  readCurrentInvoicePaymentMode,
  InvoicePaymentModesUnavailableError,
} from "@/services/invoicePaymentModes";

beforeEach(() => {
  queryMock.mockReset();
});

describe("queueInvoiceIds", () => {
  it("solo las facturas emitidas de las claves listadas, sin repetir ni nulos, ordenadas", () => {
    const claims = [
      { consultationId: "K2", status: "emitted", invoiceId: "G2" },
      { consultationId: "K1", status: "emitted", invoiceId: "G1" },
      { consultationId: "K3", status: "emitted", invoiceId: "G3" },
      { consultationId: "K4", status: "pending", invoiceId: "G4" },
      { consultationId: "K5", status: "emitted", invoiceId: null },
    ];
    expect(queueInvoiceIds(["K1", "K2", "K2", "K4", "K5"], claims)).toEqual(["G1", "G2"]);
    expect(queueInvoiceIds([], claims)).toEqual([]);
  });
});

describe("readInvoicePaymentModes", () => {
  it("una sola consulta (ANY sin cast: el tipo lo pone la columna) y el valor crudo por id", async () => {
    queryMock.mockResolvedValue({ rows: [{ invoice_id: "G1", payment_mode: "credito" }, { invoice_id: "G2", payment_mode: null }] });
    const modes = await readInvoicePaymentModes(["G1", "G2", "G3"]);
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(queryMock.mock.calls[0][0]).toBe("SELECT invoice_id, payment_mode FROM invoices WHERE invoice_id = ANY($1)");
    expect(queryMock.mock.calls[0][1]).toEqual([["G1", "G2", "G3"]]);
    expect([...modes.entries()]).toEqual([["G1", "credito"], ["G2", null]]);
    expect(modes.has("G3")).toBe(false);
  });
  it("sin ids no consulta la base", async () => {
    expect((await readInvoicePaymentModes([])).size).toBe(0);
    expect(queryMock).not.toHaveBeenCalled();
  });
  it("base caída → error tipado, nunca un mapa vacío (que se leería como «sin confirmar» o «contado»)", async () => {
    queryMock.mockRejectedValue(new Error("connection terminated"));
    await expect(readInvoicePaymentModes(["G1"])).rejects.toBeInstanceOf(InvoicePaymentModesUnavailableError);
  });
});

describe("readCurrentInvoicePaymentMode", () => {
  it("lee el selector de catalog_mapping", async () => {
    queryMock.mockResolvedValue({ rows: [{ invoice_payment_mode: "credito" }] });
    expect(await readCurrentInvoicePaymentMode()).toBe("credito");
    expect(queryMock.mock.calls[0][0]).toBe("SELECT invoice_payment_mode FROM catalog_mapping WHERE id = 1");
    queryMock.mockResolvedValue({ rows: [{ invoice_payment_mode: "contado" }] });
    expect(await readCurrentInvoicePaymentMode()).toBe("contado");
  });
  it("sin fila → contado (ausente = contado, como parsePaymentModeSetting)", async () => {
    queryMock.mockResolvedValue({ rows: [] });
    expect(await readCurrentInvoicePaymentMode()).toBe("contado");
  });
  it("NULL, fuera del enum o base caída → error tipado, nunca «contado»", async () => {
    for (const v of [null, "CREDITO", undefined]) {
      queryMock.mockResolvedValue({ rows: [{ invoice_payment_mode: v }] });
      await expect(readCurrentInvoicePaymentMode()).rejects.toBeInstanceOf(InvoicePaymentModesUnavailableError);
    }
    queryMock.mockRejectedValue(new Error("timeout"));
    await expect(readCurrentInvoicePaymentMode()).rejects.toBeInstanceOf(InvoicePaymentModesUnavailableError);
  });
});
