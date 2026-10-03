import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InvoiceHistory } from "./InvoiceHistory";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

/**
 * Task 12.3 (D4) — the dashboard passes `onAnnul` only to admins
 * (`page.tsx`, from the `vet_role` cookie). This pins the component half:
 * without `onAnnul` no "Anular factura" button is rendered, even on an
 * `Accepted` invoice. The real guard is the proxy + `requireAdmin`.
 */
const accepted: InvoiceHistoryEntry = {
  invoiceId: "INV-1",
  cufe: "CUFE-1",
  status: "Accepted",
  consultationId: "C-1",
  paymentMethod: "Efectivo",
  emittedAt: new Date("2026-10-01T12:00:00Z"),
};

const render = (onAnnul?: (id: string) => void) =>
  renderToStaticMarkup(createElement(InvoiceHistory, { entries: [accepted], rows: [], onAnnul }));

describe("InvoiceHistory — annul button (12.3)", () => {
  it("renders no annul button without onAnnul (employee)", () => {
    expect(render()).not.toContain('aria-label="Anular factura"');
  });

  it("renders the annul button on an Accepted invoice with onAnnul (admin)", () => {
    expect(render(() => {})).toContain('aria-label="Anular factura"');
  });
});
