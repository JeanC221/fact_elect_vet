import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsultationReadOnlySummary } from "@/components/ConsultationReadOnlySummary";
import { DirectEmissionSetting } from "@/components/DirectEmissionSetting";
import { PanelCard } from "@/components/ui/AdminPanel";
import { AyudaBoton } from "@/components/AyudaBoton";
import { historyTotalText } from "@/components/InvoiceHistory";
import { authErrorToSpanish } from "@/mappers/auth";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { drawerTitleText, snapshotLockText, submittingTitle } from "@/mappers/uxPulido";

/** Plan UX · UX10 — duplicados y pulido (textos y marcas de accesibilidad; ninguna regla de emisión). */
describe("UX10 — textos", () => {
  it("F-06: en Pruebas la factura no va a la DIAN; en Producción sí", () => {
    expect(submittingTitle(false)).toBe("Enviando la factura a Siigo…");
    expect(submittingTitle(true)).toBe("Enviando la factura a Siigo y la DIAN…");
  });
  it("F-08: sin «Facturar factura»", () => {
    expect(drawerTitleText("11260004512")).toBe("Emitir factura · Provet 11260004512");
    expect(drawerTitleText("C1")).toBe("Emitir factura · consulta #C1");
  });
  it("H-05: «ya están en la DIAN» solo para lo aceptado", () => {
    expect(snapshotLockText("Accepted")).toContain("ya están en la DIAN");
    expect(snapshotLockText("Rejected")).toBe("La DIAN no la aceptó: se corrige en Siigo Nube.");
    expect(snapshotLockText("Draft")).not.toContain("ya están en la DIAN");
  });
  it("L-01: sin «credenciales»", () => {
    expect(authErrorToSpanish("invalid_credentials")).toBe("El correo o la contraseña no coinciden. Revíselos e intente de nuevo.");
  });
  it("H-04: el total de una NC parcial dice dónde verlo, no «—»", () => {
    expect(historyTotalText({ total: 0, documentKind: "partial_credit_note" })).toBe("Ver en Siigo");
    expect(historyTotalText({ total: 50000, documentKind: "invoice" })).toContain("50.000");
  });
});

describe("UX10 — pantalla", () => {
  it("CA-04: el título y la casilla ya no repiten el rótulo", () => {
    const out = renderToStaticMarkup(createElement(DirectEmissionSetting, { enabled: true, server: "on", onChange: () => {} }));
    expect(out).toContain("Mostrar «Facturar» en las ventas listas");
    expect(out.match(/Facturar directo desde la cola/g)).toHaveLength(1);
  });
  it("U-03: el título de la tarjeta queda solo para lectores de pantalla", () => {
    const out = renderToStaticMarkup(createElement(PanelCard, { title: "Usuarios", hideTitle: true, children: "x" }));
    expect(out).toContain('class="sr-only"');
  });
  it("AJ-02: el botón de ayuda admite otro rótulo", () => {
    const out = renderToStaticMarkup(createElement(AyudaBoton, { pantalla: "inicio", label: "¿Qué es la fecha de inicio?" }));
    expect(out).toContain("¿Qué es la fecha de inicio?");
    expect(out).not.toContain("¿Cómo funciona?");
  });
  it("C-15: el ojo muestra el total una vez y la fecha de creación una vez", () => {
    const row = {
      id: "11260004509", clientId: "c", clientName: "Ana", clientDoc: "1", identificationType: "CC", identificationNumber: "1", email: "", phone: "",
      items: [{ code: "A", name: "Consulta", quantity: 1, lineTotal: 1000 }], patientName: "Firulais", total: 1000, paymentMethod: "Efectivo",
      provetStatus: "closed", createdAt: new Date("2026-11-19T22:40:00Z"), finalizedAt: "2026-11-19T22:48:00Z", totalMismatch: null, fullyReversed: false,
      hasCreditNote: false, queueState: { state: "PENDIENTE", reason: null, message: null },
    } as unknown as ConsultationQueueRow;
    const out = renderToStaticMarkup(createElement(ConsultationReadOnlySummary, { row, isAdmin: false, onClose: () => undefined }));
    expect(out.match(/>Total</g)).toHaveLength(1);
    expect(out.match(/19\/11 · 17:40/g)).toHaveLength(1);
  });
});
