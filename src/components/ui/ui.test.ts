import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Alert, alertRole } from "@/components/ui/Alert";
import { Badge, badgeClasses } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";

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
