import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueEmpty } from "@/components/QueueEmptyState";
import type { QueueFilter } from "@/mappers/queueFilters";

const ZERO: Record<QueueFilter, number> = { closed: 0, pending: 0, zero: 0, unmapped: 0, siigo: 0, outside: 0, discarded: 0, all: 0 };

type EmptyProps = Omit<Partial<Parameters<typeof QueueEmpty>[0]>, "counts"> & { counts?: Partial<Record<QueueFilter, number>> };

function html(props: EmptyProps): string {
  const { counts, ...rest } = props;
  return renderToStaticMarkup(createElement(QueueEmpty, { filter: "closed", search: "", counts: { ...ZERO, ...counts }, onClearSearch: () => {}, ...rest }));
}

describe("QueueEmpty · «Por facturar» vacío (Plan NC · NC10, H-7)", () => {
  it("sin consultas anteriores al inicio: mantiene «ya está facturado»", () => {
    expect(html({})).toContain("Todo lo finalizado en Provet ya está facturado.");
  });

  it("con consultas anteriores al inicio: no afirma que todo esté facturado", () => {
    const out = html({ counts: { outside: 3 } });
    expect(out).not.toContain("ya está facturado");
    expect(out).toContain("No hay consultas finalizadas después del inicio de la app.");
    expect(out).toContain("3 anteriores al inicio se facturan en Siigo Nube.");
  });

  it("singular con una sola anterior", () => {
    expect(html({ counts: { outside: 1 } })).toContain("1 anterior al inicio se factura en Siigo Nube.");
  });

  it("conserva el aviso de consultas sin finalizar", () => {
    expect(html({ counts: { outside: 2, pending: 2 } })).toContain("Hay 2 consultas sin finalizar en Provet.");
  });

  it("búsqueda y error de conexión intactos", () => {
    expect(html({ search: "luna" })).toContain("Sin resultados para «luna»");
    expect(html({ connectionIssue: true, counts: { outside: 3 } })).toContain("No se pudo traer la lista de consultas");
  });

  it("los demás filtros no cambian", () => {
    expect(html({ filter: "outside" })).toContain("No hay consultas anteriores al inicio de la app");
    expect(html({ filter: "all" })).toContain("Provet no devolvió consultas");
  });
});

describe("QueueEmpty · búsqueda sin resultados (UX11 · C-09)", () => {
  it("nombra el «n.º de factura de Provet» como el buscador, no el «número de consulta»", () => {
    const out = html({ search: "Luna" });
    expect(out).toContain("n.º de factura de Provet");
    expect(out).not.toContain("número de consulta");
  });
});
