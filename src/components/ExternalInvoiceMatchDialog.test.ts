import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ExternalInvoiceMatchDialog } from "@/components/ExternalInvoiceMatchDialog";
import { translateSiigoError } from "@/services/errorTranslator";
import { SiigoApiError } from "@/services/siigoApi";

const matches = [
  { name: "FV-3-20422", date: "2026-10-21", total: 85000 },
  { name: "FV-3-20425", date: "2026-10-21", total: 85000 },
];
const render = (props: Partial<Parameters<typeof ExternalInvoiceMatchDialog>[0]> = {}) =>
  renderToStaticMarkup(createElement(ExternalInvoiceMatchDialog, { matches, busy: false, onConfirm: () => {}, onCancel: () => {}, ...props }));

/** The `<button>` whose text is exactly `label`. */
const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*>(?:(?!</button>).)*${label}(?:(?!</button>).)*</button>`))?.[0] ?? "";

describe("ExternalInvoiceMatchDialog (F.8, mockup F-09)", () => {
  it("lists every FV with its day and total, and the checkbox naming them", () => {
    const html = render();
    expect(html).toContain("Puede que ya esté facturada en Siigo Nube");
    expect(html).toContain("FV-3-20422");
    expect(html).toContain("21/10/2026");
    expect(html).toContain("85.000");
    expect(html).toContain("Revisé Siigo Nube: esta consulta no está en FV-3-20422 ni en FV-3-20425.");
    expect(html).toContain("cerrar esta ventana no envía nada a la DIAN");
  });
  it("«Emitir de todos modos» is off until the box is ticked; «No emitir» is the way out", () => {
    const html = render();
    expect(button(html, "Emitir de todos modos")).toContain("disabled");
    expect(button(html, "No emitir")).not.toBe("");
    expect(html).toMatch(/type="checkbox"(?![^>]*checked)/);
  });
  it("closed when there is nothing to confirm", () => {
    expect(render({ matches: null })).not.toContain("Puede que ya esté facturada");
  });
});

describe("translateSiigoError — F.8 codes", () => {
  it("external_check_unavailable: the server's text, retryable (the button stays)", () => {
    const te = translateSiigoError(new SiigoApiError("external_check_unavailable", "No se pudo verificar en Siigo… Reintente.", 503));
    expect(te).toMatchObject({ code: "external_check_unavailable", message: "No se pudo verificar en Siigo… Reintente.", retryable: true, severity: "warning" });
  });
  it("external_invoice_match_too_many: the server's text, not retryable", () => {
    const te = translateSiigoError(new SiigoApiError("external_invoice_match_too_many", "Siigo tiene 51 facturas…", 409));
    expect(te).toMatchObject({ message: "Siigo tiene 51 facturas…", retryable: false });
  });
});
