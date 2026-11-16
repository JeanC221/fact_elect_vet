import { describe, expect, it } from "vitest";
import {
  IDLE, cancelAnnouncement, reduceDirectConfirm, stepDirectConfirm,
  type DirectConfirmAction, type DirectConfirmState, type RowReading,
} from "@/mappers/directConfirmState";

/**
 * Plan D · D2 (`docs/PLAN_FACTURAR_DIRECTO.md` §4.1, §8). The inline confirmation's state
 * machine: one per tab, pure. «emitir» is produced only by `confirm` on an unchanged, still
 * `ready` row; a stale signature never emits; `emitting` is immune to the queue's polling.
 */

const READY_A: RowReading = { kind: "ready", signature: "sigA" };
const READY_B: RowReading = { kind: "ready", signature: "sigB" };
const confirming = (id = "A", signature = "sigA"): DirectConfirmState => ({ phase: "confirming", id, signature });
const emitting = (id = "A", signature = "sigA"): DirectConfirmState => ({ phase: "emitting", id, signature });
const run = (state: DirectConfirmState, ...actions: DirectConfirmAction[]) => {
  const effects: unknown[] = [];
  for (const a of actions) {
    const r = stepDirectConfirm(state, a);
    state = r.state;
    if (r.effect) effects.push(r.effect);
  }
  return { state, effects };
};

describe("ask: clic [Facturar]", () => {
  it("reposo + fila lista ⇒ confirmando con la firma de esa lectura", () => {
    expect(stepDirectConfirm(IDLE, { type: "ask", id: "A", reading: READY_A })).toEqual({ state: confirming(), effect: null });
  });
  it("fila no lista o ausente ⇒ sigue igual (el [Facturar] gris no confirma)", () => {
    expect(stepDirectConfirm(IDLE, { type: "ask", id: "A", reading: { kind: "blocked", signature: "sigA" } }).state).toBe(IDLE);
    expect(stepDirectConfirm(IDLE, { type: "ask", id: "A", reading: { kind: "hidden", signature: "sigA" } }).state).toBe(IDLE);
    expect(stepDirectConfirm(IDLE, { type: "ask", id: "A", reading: undefined }).state).toBe(IDLE);
    const c = confirming();
    expect(stepDirectConfirm(c, { type: "ask", id: "B", reading: { kind: "blocked", signature: "sigB" } }).state).toBe(c);
  });
  it("clic en la fila que se confirma, ya no lista o ausente ⇒ reposo con el motivo (no espera al sondeo)", () => {
    expect(stepDirectConfirm(confirming(), { type: "ask", id: "A", reading: { kind: "blocked", signature: "x" } }).state).toEqual({ phase: "idle", last: { id: "A", reason: "not_ready" } });
    expect(stepDirectConfirm(confirming(), { type: "ask", id: "A", reading: undefined }).state).toEqual({ phase: "idle", last: { id: "A", reason: "gone" } });
  });
  it("una sola fila en confirmando: pulsar otra fila mueve la confirmación", () => {
    const { state, effects } = run(IDLE, { type: "ask", id: "A", reading: READY_A }, { type: "ask", id: "B", reading: READY_B });
    expect(state).toEqual(confirming("B", "sigB"));
    expect(effects).toEqual([]);
  });
  it("misma fila otra vez ⇒ confirmación con la firma de la lectura nueva", () => {
    expect(stepDirectConfirm(confirming(), { type: "ask", id: "A", reading: { kind: "ready", signature: "sigA2" } }).state).toEqual(confirming("A", "sigA2"));
  });
  it("emitiendo ⇒ ask ignorado (todos los botones deshabilitados, §4.2)", () => {
    const e = emitting();
    expect(stepDirectConfirm(e, { type: "ask", id: "B", reading: READY_B })).toEqual({ state: e, effect: null });
  });
});

describe("cancel: Cancelar / Esc / clic fuera / pestaña / cajón / celular / sesión", () => {
  for (const reason of ["user", "tab", "drawer", "mobile", "session"] as const) {
    it(`${reason} ⇒ reposo con el motivo y la fila`, () => {
      expect(stepDirectConfirm(confirming(), { type: "cancel", reason })).toEqual({ state: { phase: "idle", last: { id: "A", reason } }, effect: null });
    });
  }
  it("en reposo no hace nada", () => {
    expect(stepDirectConfirm(IDLE, { type: "cancel", reason: "user" }).state).toBe(IDLE);
  });
  it("emitiendo ⇒ ignorado: una emisión empezada no se cancela desde la UI", () => {
    const e = emitting();
    expect(stepDirectConfirm(e, { type: "cancel", reason: "drawer" }).state).toBe(e);
  });
});

describe("rowsChanged: tabla de invalidación de §4.1", () => {
  const changed = (readings: Record<string, RowReading>) => stepDirectConfirm(confirming(), { type: "rowsChanged", readings: new Map(Object.entries(readings)) });
  it("misma firma (otro objeto con iguales datos) ⇒ el mismo estado, sin cambio", () => {
    const c = confirming();
    const r = stepDirectConfirm(c, { type: "rowsChanged", readings: new Map([["A", { kind: "ready", signature: "sig" + "A" }]]) });
    expect(r.state).toBe(c);
    expect(r.effect).toBeNull();
  });
  it("firma distinta ⇒ reposo «changed»", () => {
    expect(changed({ A: { kind: "ready", signature: "otra" } }).state).toEqual({ phase: "idle", last: { id: "A", reason: "changed" } });
  });
  it("la fila deja de estar lista (p. ej. D7) ⇒ reposo «not_ready», aunque la firma también cambie", () => {
    expect(changed({ A: { kind: "blocked", signature: "otra" } }).state).toEqual({ phase: "idle", last: { id: "A", reason: "not_ready" } });
    expect(changed({ A: { kind: "hidden", signature: "sigA" } }).state).toEqual({ phase: "idle", last: { id: "A", reason: "not_ready" } });
  });
  it("la fila desaparece de la página ⇒ reposo «gone»", () => {
    expect(changed({ B: READY_B }).state).toEqual({ phase: "idle", last: { id: "A", reason: "gone" } });
    expect(changed({}).state).toEqual({ phase: "idle", last: { id: "A", reason: "gone" } });
  });
  it("cambios de otras filas no tocan la confirmación", () => {
    const c = confirming();
    expect(stepDirectConfirm(c, { type: "rowsChanged", readings: new Map([["A", READY_A], ["B", { kind: "blocked", signature: "x" }]]) }).state).toBe(c);
  });
  it("emitiendo ignora rowsChanged (el propio claim da EN_PROCESO o la fila sale)", () => {
    const e = emitting();
    for (const readings of [new Map<string, RowReading>(), new Map([["A", { kind: "blocked" as const, signature: "x" }]])]) {
      expect(stepDirectConfirm(e, { type: "rowsChanged", readings }).state).toBe(e);
    }
  });
  it("en reposo no hace nada (conserva el último aviso)", () => {
    const idle: DirectConfirmState = { phase: "idle", last: { id: "A", reason: "changed" } };
    expect(stepDirectConfirm(idle, { type: "rowsChanged", readings: new Map() }).state).toBe(idle);
  });
});

describe("confirm: clic [Sí, emitir $X]", () => {
  it("firma igual y fila aún lista ⇒ emitiendo + UN efecto «emitir»", () => {
    expect(stepDirectConfirm(confirming(), { type: "confirm", id: "A", reading: READY_A })).toEqual({
      state: emitting(), effect: { type: "emit", id: "A", signature: "sigA" },
    });
  });
  it("firma vieja nunca emite ⇒ reposo «changed»", () => {
    expect(stepDirectConfirm(confirming(), { type: "confirm", id: "A", reading: { kind: "ready", signature: "nueva" } })).toEqual({
      state: { phase: "idle", last: { id: "A", reason: "changed" } }, effect: null,
    });
  });
  it("fila ya no lista o ausente ⇒ reposo sin efecto", () => {
    expect(stepDirectConfirm(confirming(), { type: "confirm", id: "A", reading: { kind: "blocked", signature: "sigA" } })).toEqual({
      state: { phase: "idle", last: { id: "A", reason: "not_ready" } }, effect: null,
    });
    expect(stepDirectConfirm(confirming(), { type: "confirm", id: "A", reading: undefined })).toEqual({
      state: { phase: "idle", last: { id: "A", reason: "gone" } }, effect: null,
    });
  });
  it("dos confirm seguidos (doble clic) ⇒ 1 solo efecto «emitir»", () => {
    const { state, effects } = run(confirming(), { type: "confirm", id: "A", reading: READY_A }, { type: "confirm", id: "A", reading: READY_A });
    expect(state).toEqual(emitting());
    expect(effects).toEqual([{ type: "emit", id: "A", signature: "sigA" }]);
  });
  it("confirm de otra fila (botón viejo) ⇒ sin efecto ni cambio", () => {
    const c = confirming();
    expect(stepDirectConfirm(c, { type: "confirm", id: "B", reading: READY_B })).toEqual({ state: c, effect: null });
  });
  it("confirm en reposo ⇒ sin efecto (nunca se emite sin pasar por confirmando)", () => {
    expect(stepDirectConfirm(IDLE, { type: "confirm", id: "A", reading: READY_A })).toEqual({ state: IDLE, effect: null });
  });
});

describe("settled: respuesta (cualquiera)", () => {
  it("emitiendo ⇒ reposo sin aviso", () => {
    expect(stepDirectConfirm(emitting(), { type: "settled" })).toEqual({ state: IDLE, effect: null });
  });
  it("settled fuera de emitiendo ⇒ ignorado", () => {
    const c = confirming();
    expect(stepDirectConfirm(c, { type: "settled" }).state).toBe(c);
  });
  it("ciclo completo: ask → confirm → settled ⇒ reposo, 1 efecto; se puede volver a confirmar", () => {
    const { state, effects } = run(IDLE,
      { type: "ask", id: "A", reading: READY_A }, { type: "confirm", id: "A", reading: READY_A }, { type: "settled" },
      { type: "ask", id: "B", reading: READY_B });
    expect(state).toEqual(confirming("B", "sigB"));
    expect(effects).toHaveLength(1);
  });
});

describe("reduceDirectConfirm (para useReducer) y anuncios", () => {
  it("devuelve solo el estado de stepDirectConfirm", () => {
    expect(reduceDirectConfirm(confirming(), { type: "confirm", id: "A", reading: READY_A })).toEqual(emitting());
  });
  it("anuncio por motivo (§4.1, §4.3); not_ready lo dice el aviso normal de la fila", () => {
    expect(cancelAnnouncement({ id: "A", reason: "changed" })).toBe("Cambió en Provet o en el estado · revise");
    expect(cancelAnnouncement({ id: "4523", reason: "gone" })).toBe("Se canceló la confirmación de #4523");
    expect(cancelAnnouncement({ id: "4523", reason: "user" })).toBe("Se canceló la confirmación de #4523");
    expect(cancelAnnouncement({ id: "A", reason: "not_ready" })).toBeNull();
    expect(cancelAnnouncement(undefined)).toBeNull();
  });
});
