import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import type { QuickEditDetail } from "@/mappers/consultationQueue";

/** Plan CF · CF7 (§2) — the drawer mounts option B: one render per customer state, the Siigo read mocked. */
let siigo: SiigoCustomerState = { status: "idle" };
vi.mock("@/hooks/useSiigoCustomer", () => ({ useSiigoCustomer: () => ({ state: siigo, retry: () => {} }) }));
const { QuickEditDrawer } = await import("@/components/QuickEditDrawer");

const person = { firstName: "María José", lastName: "Pérez Gómez", organizationName: "", customerType: "0", street: "Cra 15 #92-38", city: "Medellín" };
const detail = (over: Partial<QuickEditDetail> = {}): QuickEditDetail => ({
  id: "11260004512", clientName: "María José Pérez Gómez", identificationType: "CC", identificationNumber: "123456789",
  email: "a@b.co", phone: "3105550101", patientName: "Firulais", paymentMethod: "Efectivo",
  paymentMethodOptions: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 1 }], total: 85000,
  items: [{ code: "P1", name: "Consulta", quantity: 1, lineTotal: 85000 }], createdAt: new Date("2026-10-05T12:00:00Z"),
  totalMismatch: null, fullyReversed: false, customer: person, ...over,
});
const render = (state: SiigoCustomerState, d: QuickEditDetail = detail(), over: Record<string, unknown> = {}) => {
  siigo = state;
  return renderToStaticMarkup(createElement(QuickEditDrawer, {
    detail: d, isSubmitting: false, errorMessage: null, documentTypeId: 1, sellerId: 1,
    gate: { mode: "production", modeConfirmed: true, canEmit: true, reason: null } as never, onClose: () => {}, onSubmit: () => {}, ...over,
  }));
};
const button = (out: string) => out.match(/data-testid="emit-button"[^>]*>(.*?)<\/button>/)?.[1].replace(/<svg.*?<\/svg>/g, "") ?? "";
const disabled = (out: string) => /<button[^>]*disabled=""[^>]*data-testid="emit-button"|data-testid="emit-button"[^>]*disabled=""/.test(out);
const found: SiigoCustomerState = { status: "found", name: "María José Pérez Gómez", emails: ["a@b.co"] };

describe("CF7 · el cajón por estado del cliente", () => {
  it("existente: insignia verde, solo lectura, ningún campo del cliente y «Emitir factura» sin monto", () => {
    const out = render(found);
    expect(out).toContain('data-state="existing"');
    expect(out).toContain("✓ Cliente existente");
    for (const id of ["qe-firstName", "qe-email", "qe-address", "qe-identificationNumber"]) expect(out).not.toContain(`id="${id}"`);
    expect(button(out)).toBe("Emitir factura");
    expect(disabled(out)).toBe(false);
  });

  it("existente con otro nombre en Siigo: tabla Provet ↔ factura; no bloquea", () => {
    // «MARIA PEREZ» ya no sirve: está contenido en «María José Pérez Gómez» y cuenta como el mismo nombre.
    const out = render({ status: "found", name: "CARLOS RAMIREZ", emails: ["a@b.co"] });
    expect(out).toContain("Cliente existente · nombre distinto");
    expect(out).toContain('data-testid="customer-differences"');
    expect(disabled(out)).toBe(false);
  });

  it("existente sin correo en Siigo: aviso y Reintentar; no bloquea", () => {
    const out = render({ status: "found", name: "María José Pérez Gómez", emails: [] });
    expect(out).toContain("Cliente existente · sin correo en Siigo");
    expect(out).toContain(">Reintentar</button>");
    expect(disabled(out)).toBe(false);
  });

  it("opción A: existente con la dirección vacía muestra solo ese campo, con su error visible", () => {
    const out = render(found, detail({ customer: { ...person, street: "" } }));
    expect(out).toContain('id="qe-address"');
    expect(out).toContain('id="qe-address-err"');
    expect(out).not.toContain('id="qe-email"');
    expect(disabled(out)).toBe(true);
  });

  it("nuevo: campos con su origen, chips, errores visibles al abrir (H10) y «Crear cliente y emitir»", () => {
    const out = render({ status: "not_found" }, detail({ email: "" }));
    expect(out).toContain("Cliente nuevo");
    expect(out).toContain('data-testid="customer-fold"');
    expect(out).not.toContain('data-testid="customer-chips"'); // the fold already carries the chips (no duplicate)
    expect(out.match(/✗ Correo/g)).toHaveLength(1);
    expect(out).toContain('id="qe-email-err"');
    expect(out).toMatch(/<label for="qe-firstName"[^>]*>Nombres<small[^>]*>Provet<\/small>/);
    expect(button(out)).toBe("Crear cliente y emitir");
    expect(disabled(out)).toBe(true);
  });

  it("sin confirmar: pide los datos como nuevo, ofrece Reintentar; los errores esperan al toque (E-02)", () => {
    const out = render({ status: "unavailable" }, detail({ email: "" }));
    expect(out).toContain("Sin confirmar en Siigo");
    expect(out).toContain(">Reintentar</button>");
    expect(out).toContain('id="qe-email"');
    expect(out).not.toContain('id="qe-email-err"');
    expect(button(out)).toBe("Emitir factura");
  });

  it("consumidor final: el selector lo marca, tercero 222222222222 y sin campos del cliente", () => {
    const out = render({ status: "unavailable" }, detail({ identificationNumber: "222222222222" }));
    expect(out).toContain('data-state="final_consumer"');
    expect(out).toMatch(/<input[^>]*checked=""[^>]*\/>Consumidor final/);
    expect(out).toContain("222222222222");
    expect(out).not.toContain('id="qe-firstName"');
  });

  it("selector Persona / Empresa / Consumidor final; el botón aparte «Consumidor final» ya no existe", () => {
    const out = render(found);
    expect(out).toContain('aria-label="Tipo de cliente"');
    for (const t of ["Persona", "Empresa", "Consumidor final"]) expect(out).toMatch(new RegExp(`<input[^>]*type="radio"[^>]*/>${t}</label>`));
    expect(out).not.toContain("Se emite desde «Revisar y facturar»");
  });

  it("teléfono fuera del cajón salvo que Provet traiga uno inválido (D21 lleva a él)", () => {
    expect(render({ status: "not_found" })).not.toContain('id="qe-phone"');
    const bad = render(found, detail({ phone: "12345" }));
    expect(bad).toContain('id="qe-phone"');
    expect(bad).toContain(">teléfono válido</button>");
  });

  it("un solo precio («Total factura»), ítems plegados, sin «Esc cierra» ni «Datos guardados en Siigo»", () => {
    const out = render(found);
    expect(out).toContain('data-testid="drawer-total"');
    expect(out).toContain("1 ítem");
    expect(out).not.toContain("Esc cierra");
    expect(out).not.toContain("Total $ 85.000 · Pagado");
    expect(out).not.toContain("existing-customer-notice");
    expect(out).toContain('data-testid="payment-ledger"');
  });

  it("consultando Siigo: insignia gris y ningún campo válido a la vista", () => {
    const out = render({ status: "loading" });
    expect(out).toContain("Consultando Siigo…");
    expect(out).not.toContain('id="qe-email"');
  });

  it("documento inválido: Siigo no se consulta y se piden los datos como sin confirmar, sin Reintentar", () => {
    const out = render({ status: "idle" }, detail({ identificationNumber: "" }));
    expect(out).toContain("Sin confirmar en Siigo");
    expect(out).toContain('id="qe-identificationNumber"');
    expect(out).not.toContain(">Reintentar</button>");
  });
});

describe("CF7 · hallazgos del /code-review high", () => {
  it("pago que no cuadra: «Para emitir falta» lo dice y lleva a «Pagado» (D13 no tiene enlace propio)", () => {
    const out = render(found, detail({ total: 80000 }));
    expect(out).toContain(">valor pagado (no cuadra)</button>");
    expect(disabled(out)).toBe(true);
  });
});
