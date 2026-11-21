import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueDocKind } from "@/components/QueueDocKind";
import { QueueDocLabel } from "@/components/QueueCells";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

const row = (consultationId: string | null) =>
  ({ id: "11260011724", consultationId } as unknown as ConsultationQueueRow);
const html = (c: string | null) => renderToStaticMarkup(createElement(QueueDocLabel, { row: row(c) }));

describe("Mockup 25 · propuesta A: chip de color con icono bajo el número", () => {
  it("la consulta lleva chip azul con icono (aria-hidden) y texto «Consulta»", () => {
    const h = html("77");
    expect(h).toContain("11260011724");
    expect(h).toContain("bg-info-bg");
    expect(h).toContain("Consulta");
    expect(h).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("la venta lleva chip verde azulado propio con icono y «Venta de mostrador»; no usa el verde de «Aceptada»", () => {
    const h = html(null);
    expect(h).toContain("bg-sale-bg");
    expect(h).toContain("Venta de mostrador");
    expect(h).not.toContain("status-accepted");
    expect(h).toMatch(/<svg[^>]*aria-hidden="true"/);
  });

  it("los dos chips se distinguen por color: ninguna clase de color es compartida", () => {
    const c = renderToStaticMarkup(createElement(QueueDocKind, { sale: false }));
    const v = renderToStaticMarkup(createElement(QueueDocKind, { sale: true }));
    expect(c).not.toContain("sale-");
    expect(v).not.toContain("info-");
  });
});
