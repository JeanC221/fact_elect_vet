import { describe, it, expect } from "vitest";
import type { QueueRowState } from "@/mappers/queueState";
import {
  applyDismissal,
  dismissOutcome,
  restoreOutcome,
  describeQueueDismiss,
  describeQueueRestore,
} from "./queueDismissal";

/**
 * Plan V · V3.2 — «Ya está en Siigo» (descartar) y «Volver a la lista»
 * (restaurar). Puro: el estado DESCARTADA en el cruce, las respuestas HTTP de
 * `/api/queue-dismissals` y su auditoría.
 */

const AT = new Date("2026-11-20T15:30:00.000Z");
const PENDING: QueueRowState = { state: "PENDIENTE", reason: null, message: null };
const REBILL: QueueRowState = { state: "PENDIENTE", reason: "rebill", message: "Factura anulada", creditNoteId: "nc-1" };
const EDITING: QueueRowState = {
  state: "EN_EDICION",
  reason: "editing_elsewhere",
  message: null,
  editing: { mine: false, role: "employee", until: AT, name: "Jean", sameUser: false },
};

describe("applyDismissal — el descarte solo saca de facturación una fila facturable", () => {
  it("sin descarte ⇒ la fila tal cual (el mismo objeto)", () => {
    expect(applyDismissal(PENDING, null)).toBe(PENDING);
    expect(applyDismissal(PENDING, undefined)).toBe(PENDING);
  });

  it.each([
    ["PENDIENTE", PENDING],
    ["PENDIENTE (rebill)", REBILL],
    ["EN_EDICION", EDITING],
  ])("%s descartada ⇒ DESCARTADA, con quién y desde cuándo", (_name, row) => {
    const out = applyDismissal(row, { at: AT, name: "Andrea" });
    expect(out).toEqual({ state: "DESCARTADA", reason: null, message: "Descartada por Andrea", since: AT });
  });

  it("sin nombre (fila de staff sin display_name) ⇒ «Descartada», nunca un id", () => {
    expect(applyDismissal(PENDING, { at: AT, name: null }).message).toBe("Descartada");
    expect(applyDismissal(PENDING, { at: AT, name: "   " }).message).toBe("Descartada");
  });

  it.each<[string, QueueRowState]>([
    ["FACTURADO", { state: "FACTURADO", reason: null, message: null, invoiceId: "inv-1" }],
    ["EN_PROCESO", { state: "EN_PROCESO", reason: "emitting", message: "Emitiéndose", since: AT }],
    ["ERROR", { state: "ERROR", reason: "unknown", message: "x" }],
    ["FUERA_DE_CORTE", { state: "FUERA_DE_CORTE", reason: "before_billing_start", message: "x" }],
  ])("%s descartada ⇒ el estado del claim/historial manda (no se oculta)", (_name, row) => {
    expect(applyDismissal(row, { at: AT, name: "Andrea" })).toBe(row);
  });

  it("una fecha inválida falla en voz alta", () => {
    expect(() => applyDismissal(PENDING, { at: new Date("x"), name: "Andrea" })).toThrow();
  });
});

describe("dismissOutcome / restoreOutcome — lo que responde la ruta", () => {
  it("descarte nuevo ⇒ 200 con la fecha y alreadyDismissed false", () => {
    expect(dismissOutcome({ dismissed_at: AT, dismissed_name: "Andrea", fresh: true })).toEqual({
      status: 200,
      body: { dismissedAt: AT.toISOString(), dismissedBy: "Andrea", alreadyDismissed: false },
    });
  });

  it("ya descartada ⇒ 200 idempotente con la fecha y la persona ORIGINALES", () => {
    expect(dismissOutcome({ dismissed_at: AT, dismissed_name: "Jean", fresh: false })).toEqual({
      status: 200,
      body: { dismissedAt: AT.toISOString(), dismissedBy: "Jean", alreadyDismissed: true },
    });
  });

  it("V3.3 — un claim que impide descartar ⇒ 409 queue_row_claimed (el texto lo da dismissalGate)", () => {
    expect(dismissOutcome({ blockedBy: "emitted" })).toEqual({
      status: 409,
      body: { error: { code: "queue_row_claimed", message: "La app ya emitió esta factura en Siigo: no se puede descartar." } },
    });
  });

  it("sin fila después de escribir ⇒ falla en voz alta (no puede pasar)", () => {
    expect(() => dismissOutcome(undefined)).toThrow();
  });

  it("restaurar ⇒ 200; ya restaurada ⇒ 200 idempotente; nunca descartada ⇒ 404 en español", () => {
    expect(restoreOutcome({ restored_at: AT, fresh: true })).toEqual({ status: 200, body: { restoredAt: AT.toISOString(), alreadyRestored: false } });
    expect(restoreOutcome({ restored_at: AT, fresh: false })).toEqual({ status: 200, body: { restoredAt: AT.toISOString(), alreadyRestored: true } });
    const missing = restoreOutcome(undefined);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: { code: "not_dismissed", message: expect.stringMatching(/no está descartada/) } });
  });
});

describe("auditoría — evento con la clave de la factura, sin nombre ni correo", () => {
  const KEY = "11260000123";

  it("descartar ⇒ queue.dismiss ok, la clave en consultation_id (D-1)", () => {
    expect(
      describeQueueDismiss({ request: { documentKey: KEY }, query: {}, status: 200, response: { documentKey: KEY, dismissedBy: "Andrea", alreadyDismissed: false } }),
    ).toEqual({ event: "queue.dismiss", outcome: "ok", http_status: 200, code: "dismissed", consultation_id: KEY });
    expect(
      describeQueueDismiss({ request: { documentKey: KEY }, query: {}, status: 200, response: { documentKey: KEY, alreadyDismissed: true } }),
    ).toMatchObject({ outcome: "ok", code: "already_dismissed" });
  });

  it("restaurar ⇒ queue.restore; la clave sale de la query del DELETE", () => {
    expect(
      describeQueueRestore({ request: undefined, query: { documentKey: KEY }, status: 200, response: { documentKey: KEY, alreadyRestored: false } }),
    ).toEqual({ event: "queue.restore", outcome: "ok", http_status: 200, code: "restored", consultation_id: KEY });
    expect(
      describeQueueRestore({ request: undefined, query: { documentKey: KEY }, status: 404, response: { error: { code: "not_dismissed" } } }),
    ).toEqual({ event: "queue.restore", outcome: "blocked", http_status: 404, code: "not_dismissed", consultation_id: KEY });
  });

  it("una clave inválida no entra al evento; una excepción es uncertain; un 503 es failed", () => {
    expect(describeQueueDismiss({ request: { documentKey: "123" }, query: {}, status: 400, response: { error: { code: "invalid_document_key" } } })).toEqual({
      event: "queue.dismiss", outcome: "blocked", http_status: 400, code: "invalid_document_key", consultation_id: null,
    });
    expect(describeQueueDismiss({ request: { documentKey: KEY }, query: {}, status: null, response: undefined })).toMatchObject({ outcome: "uncertain", consultation_id: KEY });
    expect(describeQueueDismiss({ request: { documentKey: KEY }, query: {}, status: 503, response: { error: { code: "database_unavailable" } } })).toMatchObject({ outcome: "failed" });
  });

  it("un 401/403 (sin sesión) no se registra: lo decide withAudit, aquí se describe igual sin datos personales", () => {
    const e = describeQueueDismiss({ request: { documentKey: KEY, name: "Andrea", email: "a@b.co" }, query: {}, status: 200, response: { dismissedBy: "Andrea" } });
    expect(JSON.stringify(e)).not.toMatch(/Andrea|a@b\.co/);
  });
});
