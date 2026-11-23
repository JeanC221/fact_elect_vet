import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionExpiredDialog } from "@/components/SessionExpiredDialog";

describe("SessionExpiredDialog (Q-08 / M-04)", () => {
  it("cerrado no pinta nada", () => {
    expect(renderToStaticMarkup(createElement(SessionExpiredDialog, { open: false }))).toBe("");
  });

  it("abierto: alertdialog con el texto aprobado y «Iniciar sesión»", () => {
    const html = renderToStaticMarkup(createElement(SessionExpiredDialog, { open: true }));
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain("Su sesión se cerró");
    expect(html).toContain("Pasa a las 8 horas o cuando Administración cambia su cuenta");
    expect(html).toContain("Las facturas ya emitidas están a salvo");
    expect(html).toContain("Iniciar sesión");
  });
});
