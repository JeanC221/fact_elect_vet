import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SandboxCreditNoteNote } from "@/components/SandboxCreditNoteNote";
import { CreditNoteModal } from "@/components/CreditNoteModal";
import { creditNoteModeNote, SANDBOX_CREDIT_NOTE_WARNING, UNCONFIRMED_CREDIT_NOTE_WARNING, type CreditNoteModeNote } from "@/mappers/emissionModeCopy";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";

const note = (mode: CreditNoteModeNote) => renderToStaticMarkup(createElement(SandboxCreditNoteNote, { mode }));
const row = { invoiceId: "g1", invoiceNumber: "FV-1-1", clientName: "Ana Prueba", clientDoc: "CC 1", patientName: "Max", total: 85000, emittedAt: new Date("2026-11-23T10:00:00Z"), status: "Accepted" } as unknown as InvoiceHistoryRow;
const modal = (modeNote?: CreditNoteModeNote) => renderToStaticMarkup(createElement(CreditNoteModal, { row, isSubmitting: false, error: null, modeNote, onClose: () => {}, onConfirm: () => {} }));

describe("UX1a · aviso de nota crédito según el modo (G-06)", () => {
  it("Pruebas confirmado: la nota crédito sí se envía a la DIAN", () => {
    expect(note("sandbox")).toContain("Está en modo Pruebas, pero la nota crédito sí se envía a la DIAN.");
    expect(note("sandbox")).toContain('data-testid="sandbox-credit-note-note"');
    expect(SANDBOX_CREDIT_NOTE_WARNING).toBe("Está en modo Pruebas, pero la nota crédito sí se envía a la DIAN.");
  });
  it("modo sin confirmar: no afirma Pruebas, avisa igual", () => {
    expect(note("unconfirmed")).toContain("No se pudo confirmar el modo. Si está en Pruebas, la nota crédito igual se envía a la DIAN.");
    expect(note("unconfirmed")).not.toContain("Está en modo Pruebas");
    expect(UNCONFIRMED_CREDIT_NOTE_WARNING).toContain("igual se envía a la DIAN");
  });
  it("Producción confirmado: nada", () => { expect(note(null)).toBe(""); });
  it("creditNoteModeNote: solo lo que el servidor confirmó", () => {
    expect(creditNoteModeNote({ mode: "sandbox", modeConfirmed: true })).toBe("sandbox");
    expect(creditNoteModeNote({ mode: "production", modeConfirmed: true })).toBeNull();
    expect(creditNoteModeNote({ mode: "production", modeConfirmed: false })).toBe("unconfirmed");
    expect(creditNoteModeNote({ mode: "sandbox", modeConfirmed: false })).toBe("unconfirmed");
  });
  it("el diálogo de anulación lo muestra encima de «Esto no se puede deshacer» solo cuando hay aviso", () => {
    const on = modal("sandbox");
    expect(on.indexOf("sandbox-credit-note-note")).toBeGreaterThan(-1);
    expect(on.indexOf("sandbox-credit-note-note")).toBeLessThan(on.indexOf("Esto no se puede deshacer"));
    expect(modal("unconfirmed")).toContain("sandbox-credit-note-note");
    expect(modal(null)).not.toContain("sandbox-credit-note-note");
    expect(modal()).not.toContain("sandbox-credit-note-note");
  });
});
