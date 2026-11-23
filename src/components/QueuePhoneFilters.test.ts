import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueFilterNote, QueueFiltersToggle } from "@/components/QueuePhoneFilters";

describe("UX11 · C-05 botón «Filtros» del celular", () => {
  it("solo se ve bajo 640 px, con el número de filtros y el estado expandido", () => {
    const out = renderToStaticMarkup(createElement(QueueFiltersToggle, { open: false, count: 2, onToggle: () => {} }));
    expect(out).toContain("sm:hidden");
    expect(out).toContain("Filtros (2)");
    expect(out).toContain('aria-expanded="false"');
  });
  it("sin filtros no muestra «(0)»", () => {
    const out = renderToStaticMarkup(createElement(QueueFiltersToggle, { open: true, count: 0, onToggle: () => {} }));
    expect(out).toContain(">Filtros<");
    expect(out).toContain('aria-expanded="true"');
  });
});

describe("UX11 · notas de la vista (movidas de ConsultationQueue sin cambiar el texto)", () => {
  const note = (filter: "closed" | "pending" | "zero" | "siigo" | "outside") => renderToStaticMarkup(createElement(QueueFilterNote, { filter, pending: 3 }));
  it("closed no lleva nota", () => expect(note("closed")).toBe(""));
  it("conserva los textos", () => {
    expect(note("zero")).toContain("Finalizadas en Provet con total $ 0");
    expect(note("siigo")).toContain("Ya existen en Siigo Nube. No se emiten desde aquí.");
    expect(note("outside")).toContain("Desde la fecha de inicio de la app (Ajustes), se factura aquí.");
    expect(note("pending")).toContain("3");
  });
});
