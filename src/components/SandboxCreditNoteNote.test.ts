import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SandboxCreditNoteNote } from "@/components/SandboxCreditNoteNote";
import { CreditNoteModal } from "@/components/CreditNoteModal";
import { SANDBOX_CREDIT_NOTE_WARNING } from "@/mappers/emissionModeCopy";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";

const note = (sandbox: boolean) => renderToStaticMarkup(createElement(SandboxCreditNoteNote, { sandbox }));
const row = { invoiceId: "g1", invoiceNumber: "FV-1-1", clientName: "Ana Prueba", clientDoc: "CC 1", patientName: "Max", total: 85000, emittedAt: new Date("2026-11-23T10:00:00Z"), status: "Accepted" } as unknown as InvoiceHistoryRow;
const modal = (sandbox?: boolean) => renderToStaticMarkup(createElement(CreditNoteModal, { row, isSubmitting: false, error: null, sandbox, onClose: () => {}, onConfirm: () => {} }));

describe("UX1a · aviso de nota crédito en modo Pruebas (G-06)", () => {
  it("con Pruebas confirmado dice que la nota crédito sí se envía a la DIAN", () => {
    expect(note(true)).toContain("Está en modo Pruebas, pero la nota crédito sí se envía a la DIAN.");
    expect(note(true)).toContain('data-testid="sandbox-credit-note-note"');
    expect(SANDBOX_CREDIT_NOTE_WARNING).toBe("Está en modo Pruebas, pero la nota crédito sí se envía a la DIAN.");
  });
  it("sin Pruebas confirmado no sale", () => {
    expect(note(false)).toBe("");
  });
  it("el diálogo de anulación lo muestra encima de «Esto no se puede deshacer» solo en Pruebas", () => {
    const on = modal(true);
    expect(on).toContain("sandbox-credit-note-note");
    expect(on.indexOf("sandbox-credit-note-note")).toBeLessThan(on.indexOf("Esto no se puede deshacer"));
    expect(modal(false)).not.toContain("sandbox-credit-note-note");
    expect(modal()).not.toContain("sandbox-credit-note-note");
  });
});
