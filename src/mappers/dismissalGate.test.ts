import { describe, it, expect } from "vitest";
import {
  DismissalGateError,
  claimBlocksDismissal,
  dismissBlockedOutcome,
  dismissalCheckUnavailableError,
  dismissedEmissionError,
} from "./dismissalGate";

/**
 * Plan V · V3.3 — «una factura descartada no se emite» (servidor). Puro: los
 * errores y textos de la guarda de `POST /api/invoices` y la regla de qué claim
 * impide descartar en `POST /api/queue-dismissals`.
 */

const KEY = "11260000123";

describe("dismissedEmissionError — emitir una factura descartada ⇒ 409 en español", () => {
  it("con nombre: dice quién la descartó, que no se envió nada y cómo volver a emitirla", () => {
    const err = dismissedEmissionError(KEY, { at: new Date("2026-11-20T15:30:00Z"), name: "Andrea" });
    expect(err).toBeInstanceOf(DismissalGateError);
    expect(err.status).toBe(409);
    expect(err.code).toBe("queue_row_dismissed");
    expect(err.message).toBe(
      "La factura N.º 11260000123 fue descartada («Ya está en Siigo») por Andrea. No se envió nada a Siigo. " +
        "Si debe emitirse desde la app, primero use «Volver a la lista».",
    );
  });

  it("sin nombre (persona sin display_name): el mismo texto sin «por …»", () => {
    const err = dismissedEmissionError(KEY, { at: new Date(), name: null });
    expect(err.message).toBe(
      "La factura N.º 11260000123 fue descartada («Ya está en Siigo»). No se envió nada a Siigo. " +
        "Si debe emitirse desde la app, primero use «Volver a la lista».",
    );
  });

  it("nombre solo con espacios ⇒ como sin nombre", () => {
    expect(dismissedEmissionError(KEY, { at: new Date(), name: "   " }).message).not.toContain(" por ");
  });
});

describe("dismissalCheckUnavailableError — la base no respondió ⇒ 503, nunca «no descartada»", () => {
  it("503 database_unavailable en español, con la causa conservada", () => {
    const cause = new Error("connection reset");
    const err = dismissalCheckUnavailableError(cause);
    expect(err).toBeInstanceOf(DismissalGateError);
    expect(err.status).toBe(503);
    expect(err.code).toBe("database_unavailable");
    expect(err.message).toBe("No se pudo verificar si la factura fue descartada: la base de datos no respondió. No se envió la factura a Siigo; puede reintentar.");
    expect(err.cause).toBe(cause);
  });
});

describe("claimBlocksDismissal — qué claim impide «Ya está en Siigo»", () => {
  it.each(["pending", "emitted", "unknown", "annulling"])("%s ⇒ bloquea (la app emitió, emite o anula esa factura)", (status) => {
    expect(claimBlocksDismissal(status)).toBe(true);
  });

  it("annulled ⇒ no bloquea (la factura de la app se anuló: volver a facturar es legítimo, también a mano)", () => {
    expect(claimBlocksDismissal("annulled")).toBe(false);
  });

  it("un estado desconocido ⇒ bloquea (falla en voz alta, nunca deja pasar)", () => {
    expect(claimBlocksDismissal("resolved")).toBe(true);
    expect(claimBlocksDismissal("")).toBe(true);
  });
});

describe("dismissBlockedOutcome — 409 queue_row_claimed con un texto por estado", () => {
  it("emitted: la app ya la emitió", () => {
    expect(dismissBlockedOutcome("emitted")).toEqual({
      status: 409,
      body: { error: { code: "queue_row_claimed", message: "La app ya emitió esta factura en Siigo: no se puede descartar." } },
    });
  });

  it("pending y annulling: otro puesto la está emitiendo o anulando", () => {
    const text = "Otro puesto está emitiendo o anulando esta factura en este momento: no se puede descartar. Espere y revise la cola.";
    expect(dismissBlockedOutcome("pending").body).toEqual({ error: { code: "queue_row_claimed", message: text } });
    expect(dismissBlockedOutcome("annulling").body).toEqual({ error: { code: "queue_row_claimed", message: text } });
  });

  it("unknown (y cualquier otro): emisión sin confirmar, la verifica un administrador", () => {
    const text =
      "Esta factura tiene una emisión sin confirmar desde la app: un administrador debe verificarla en Siigo Nube antes de descartarla.";
    expect(dismissBlockedOutcome("unknown").body).toEqual({ error: { code: "queue_row_claimed", message: text } });
    expect(dismissBlockedOutcome("resolved").body).toEqual({ error: { code: "queue_row_claimed", message: text } });
  });
});
