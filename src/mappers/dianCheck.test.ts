import { describe, it, expect } from "vitest";
import { applyDianCheckToHistory, dianCheckToastMessage, parseDianCheckResponse } from "./dianCheck";
import type { InvoiceHistoryEntry } from "./invoiceHistory";

/** Task 11.12 — the client side of «Consultar DIAN». */

const row = (invoiceId: string, status: InvoiceHistoryEntry["status"]): InvoiceHistoryEntry => ({
  invoiceId, cufe: "", status, consultationId: "7", paymentMethod: "Efectivo", emittedAt: new Date("2026-10-06T10:00:00Z"),
});

describe("parseDianCheckResponse", () => {
  it("checked with a row → entry with Dates", () => {
    const parsed = parseDianCheckResponse({ result: "checked", outcome: "accepted", entry: { ...row("A", "Accepted"), emittedAt: "2026-10-06T10:00:00Z" } });
    expect(parsed).toMatchObject({ result: "checked", outcome: "accepted", entry: { invoiceId: "A", status: "Accepted" } });
    expect(parsed?.entry?.emittedAt).toBeInstanceOf(Date);
  });

  it("a row that fails the schema is dropped, the answer kept", () => {
    expect(parseDianCheckResponse({ result: "throttled", entry: { invoiceId: "A" } })).toEqual({ result: "throttled", entry: null });
  });

  it("an error body or an unknown result → null", () => {
    expect(parseDianCheckResponse({ error: { code: "x" } })).toBeNull();
    expect(parseDianCheckResponse({ result: "other", entry: null })).toBeNull();
    expect(parseDianCheckResponse(null)).toBeNull();
  });
});

describe("applyDianCheckToHistory", () => {
  it("the server's row replaces the one with its id, order kept", () => {
    const history = [row("A", "Draft"), row("B", "Draft")];
    expect(applyDianCheckToHistory(history, row("A", "Accepted")).map((e) => [e.invoiceId, e.status])).toEqual([["A", "Accepted"], ["B", "Draft"]]);
  });

  it("P4/A2: la marca «Recibo hecho» (solo del listado) sobrevive a la consulta DIAN", () => {
    const at = new Date("2026-11-16T20:00:00Z");
    const [a] = applyDianCheckToHistory([{ ...row("A", "Draft"), receiptConfirmedAt: at }], row("A", "Accepted"));
    expect(a).toMatchObject({ status: "Accepted", receiptConfirmedAt: at });
  });

  it("no row → history unchanged (same array)", () => {
    const history = [row("A", "Draft")];
    expect(applyDianCheckToHistory(history, null)).toBe(history);
  });
});

describe("dianCheckToastMessage", () => {
  it.each([
    [{ result: "throttled", entry: null }, /menos de 1 minuto/],
    [{ result: "checked", outcome: "accepted", entry: null }, /aceptó el documento FV-1/],
    [{ result: "checked", outcome: "rejected", entry: null }, /rechazó el documento FV-1.*Siigo Nube/],
    [{ result: "checked", outcome: "unchanged", entry: row("A", "Rejected") }, /sigue rechazado/],
    [{ result: "checked", outcome: "unchanged", entry: row("A", "Draft") }, /sigue sin respuesta de la DIAN\. Es normal hasta 1 hora; la app vuelve a preguntar sola\.$/],
    // A concurrent pass settled it first (`row_changed`): the row says so, not «pending».
    [{ result: "checked", outcome: "unchanged", entry: row("A", "Accepted") }, /ya está aceptado/],
    [{ result: "checked", outcome: "unchanged", entry: null }, /sin cambios en el estado DIAN/],
  ] as const)("%j", (response, text) => {
    const message = dianCheckToastMessage("FV-1", response as never);
    expect(message).toMatch(text);
    expect(message).not.toMatch(/automáticamente/);
  });
});
