import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ErrorBanner } from "@/components/ErrorBanner";
import { classifyQueueFailure } from "@/hooks/queueConnectionNotice";

const notice = classifyQueueFailure({ thrown: false, status: 502, serverMessage: "Provet /consultation/ falló (HTTP 502).", online: true, lastOkAt: null, hasRows: true, pollSeconds: 20 });
const render = (isAdmin: boolean, onRetry?: () => void) =>
  renderToStaticMarkup(createElement(ErrorBanner, { error: notice, retryAttempt: 0, maxRetries: 5, onQuickAction: () => {}, onDismiss: () => {}, onRetry, isAdmin }));

describe("ErrorBanner · avisos de conexión (Q-06)", () => {
  it("recepción: título, texto y «Reintentar ahora», sin el texto técnico", () => {
    const html = render(false, () => {});
    expect(html).toContain("Provet no responde");
    expect(html).toContain("Reintentar ahora");
    expect(html).not.toContain("HTTP 502");
  });
  it("administración: texto técnico plegado en «Detalle para el administrador»", () => {
    const html = render(true, () => {});
    expect(html).toContain("<details");
    expect(html).toContain("Detalle para el administrador");
    expect(html).toContain("HTTP 502");
  });
  it("sin onRetry no hay botón", () => expect(render(false)).not.toContain("Reintentar"));
});

describe("ErrorBanner · acción «Recargar» (PC3)", () => {
  const stale = { code: "emission_setting_mismatch", message: "El comprobante o el vendedor de Ajustes cambió.", severity: "warning" as const, quickAction: "reload" as const, retryable: true };
  const html = renderToStaticMarkup(createElement(ErrorBanner, { error: stale, retryAttempt: 0, maxRetries: 5, onQuickAction: () => {}, onDismiss: () => {} }));
  it("muestra el botón Recargar", () => expect(html).toContain("Recargar"));
});
