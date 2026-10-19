import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Alert, alertRole } from "@/components/ui/Alert";
import { Badge, badgeClasses } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Drawer, drawerClasses } from "@/components/ui/Drawer";
import { nextFocusIndex } from "@/components/ui/useDialogBehavior";

describe("Button", () => {
  it("usa las alturas del sistema (28/32/40) y el icono es cuadrado", () => {
    expect(buttonClasses({ size: "sm" })).toContain("h-7");
    expect(buttonClasses({ size: "md" })).toContain("h-8");
    expect(buttonClasses({ size: "lg" })).toContain("h-10");
    expect(buttonClasses({ variant: "icon", size: "md" })).toContain("w-8");
  });
  it("danger usa los tokens danger; block ocupa el ancho", () => {
    expect(buttonClasses({ variant: "danger" })).toContain("bg-danger");
    expect(buttonClasses({ block: true })).toContain("w-full");
  });
  it("type=button por defecto y respeta disabled", () => {
    const html = renderToStaticMarkup(createElement(Button, { variant: "primary", disabled: true }, "Emitir"));
    expect(html).toContain('type="button"');
    expect(html).toContain("disabled");
    expect(html).toContain("Emitir");
  });
});

describe("Badge", () => {
  it("5 tonos distintos, 12 px de texto", () => {
    const set = new Set((["ok", "warn", "err", "info", "neutral"] as const).map(badgeClasses));
    expect(set.size).toBe(5);
    expect(badgeClasses("ok")).toContain("text-xs");
  });
  it("pinta ícono + texto", () => {
    const html = renderToStaticMarkup(createElement(Badge, { tone: "ok", icon: createElement("svg", { "aria-hidden": "true" }), children: "Aceptada" }));
    expect(html).toContain("<svg");
    expect(html).toContain("Aceptada");
  });
});

describe("Alert", () => {
  it("error y advertencia = role alert; info y éxito = status", () => {
    expect(alertRole("err")).toBe("alert");
    expect(alertRole("warn")).toBe("alert");
    expect(alertRole("info")).toBe("status");
    expect(alertRole("ok")).toBe("status");
  });
  it("título, texto, acciones y detalle plegable; sin cerrar si no hay onDismiss", () => {
    const html = renderToStaticMarkup(
      createElement(Alert, { tone: "err", title: "Qué pasó", actions: createElement("b", null, "Acción"), detail: "textual de Siigo", detailLabel: "Detalle para administración" }, "Qué hacer"),
    );
    expect(html).toContain('role="alert"');
    for (const t of ["Qué pasó", "Qué hacer", "Acción", "textual de Siigo", "<details", "Detalle para administración"]) expect(html).toContain(t);
    expect(html).not.toContain('aria-label="Cerrar"');
  });
  it("con onDismiss muestra el botón Cerrar", () => {
    expect(renderToStaticMarkup(createElement(Alert, { tone: "info", title: "x", onDismiss: () => {} }))).toContain('aria-label="Cerrar"');
  });
});

describe("nextFocusIndex (foco atrapado)", () => {
  it("Tab da la vuelta al final y Shift+Tab al principio", () => {
    expect(nextFocusIndex(2, 3, false)).toBe(0);
    expect(nextFocusIndex(0, 3, true)).toBe(2);
    expect(nextFocusIndex(0, 3, false)).toBe(1);
  });
  it("si el foco está fuera entra por el primero (Tab) o el último (Shift+Tab); sin elementos, -1", () => {
    expect(nextFocusIndex(-1, 3, false)).toBe(0);
    expect(nextFocusIndex(-1, 3, true)).toBe(2);
    expect(nextFocusIndex(0, 0, false)).toBe(-1);
  });
});

describe("Drawer", () => {
  it("480 px por defecto, 560 en wide", () => {
    expect(drawerClasses()).toContain("w-[480px]");
    expect(drawerClasses("wide")).toContain("w-[560px]");
  });
  it("cerrado no pinta nada", () => {
    expect(renderToStaticMarkup(createElement(Drawer, { open: false, title: "T", onClose: () => {} }, "x"))).toBe("");
  });
  it("diálogo modal con título; el pie va después del cuerpo que se desplaza", () => {
    const html = renderToStaticMarkup(
      createElement(Drawer, { open: true, title: "Edición Rápida", onClose: () => {}, footer: createElement("b", null, "PIE") }, createElement("i", null, "CUERPO")),
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("aria-labelledby");
    expect(html.indexOf("overflow-y-auto")).toBeLessThan(html.indexOf("CUERPO"));
    expect(html.indexOf("CUERPO")).toBeLessThan(html.indexOf("<footer"));
    expect(html.indexOf("<footer")).toBeLessThan(html.indexOf("PIE"));
  });
  it("busy deshabilita la X", () => {
    const html = renderToStaticMarkup(createElement(Drawer, { open: true, title: "T", busy: true, onClose: () => {} }, "x"));
    expect(html).toMatch(/<button[^>]*aria-label="Cerrar"[^>]*disabled|<button[^>]*disabled[^>]*aria-label="Cerrar"/);
  });
});

describe("ConfirmDialog", () => {
  const base = { open: true, title: "Anular la factura FE-1-2181", confirmLabel: "Anular factura", onConfirm: () => {}, onCancel: () => {} };
  it("cerrado no pinta nada", () => {
    expect(renderToStaticMarkup(createElement(ConfirmDialog, { ...base, open: false }))).toBe("");
  });
  it("alertdialog con título, resumen, consecuencia y el verbo exacto en botón danger", () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmDialog, { ...base, summary: "Resumen X", consequence: "No se puede deshacer" }),
    );
    expect(html).toContain('role="alertdialog"');
    for (const t of ["Anular la factura FE-1-2181", "Resumen X", "No se puede deshacer", "Anular factura", "Cancelar"]) expect(html).toContain(t);
    expect(html).toContain("bg-danger");
    expect(html).not.toContain("Ctrl+Enter");
  });
  it("tone primary no usa danger; confirmDisabled y busy deshabilitan el verbo", () => {
    expect(renderToStaticMarkup(createElement(ConfirmDialog, { ...base, tone: "primary" }))).not.toContain("bg-danger");
    const disabled = renderToStaticMarkup(createElement(ConfirmDialog, { ...base, confirmDisabled: true }));
    expect(disabled).toMatch(/disabled=""[^>]*>Anular factura|<button[^>]*disabled[^>]*>Anular factura/);
    const busy = renderToStaticMarkup(createElement(ConfirmDialog, { ...base, busy: true, busyLabel: "Anulando…" }));
    expect(busy).toContain("Anulando…");
  });
  it("error de un intento anterior se anuncia con role alert", () => {
    expect(renderToStaticMarkup(createElement(ConfirmDialog, { ...base, error: "Falló" }))).toContain('role="alert"');
  });
});
