import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BillingStartCard } from "@/components/BillingStartCard";

describe("BillingStartCard", () => {
  it("antes de leer no afirma nada sobre la fecha (ni «sin fecha» ni botones de edición)", () => {
    for (const isAdmin of [true, false]) {
      const m = renderToStaticMarkup(createElement(BillingStartCard, { isAdmin }));
      expect(m).toContain("Inicio de la app");
      expect(m).toContain("Leyendo la fecha de inicio");
      expect(m).not.toContain("Sin fecha de inicio");
      expect(m).not.toContain("Fijar fecha");
      expect(m).not.toContain("Cambiar fecha");
    }
  });
});
