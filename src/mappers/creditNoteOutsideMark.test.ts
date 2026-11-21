import { describe, expect, it } from "vitest";
import {
  describeOutsideMark,
  describeOutsideUnmark,
  markOutcome,
  outsideMarkBodySchema,
  unmarkOutcome,
  outsideMarkFailureMessage,
} from "@/mappers/creditNoteOutsideMark";

describe("outsideMarkBodySchema", () => {
  it("acepta el id de Provet y un número de Siigo opcional (recortado)", () => {
    expect(outsideMarkBodySchema.parse({ provetCreditNoteId: "29394" })).toEqual({ provetCreditNoteId: "29394" });
    expect(outsideMarkBodySchema.parse({ provetCreditNoteId: "29394", siigoNumber: "  NC-1-123 " })).toEqual({ provetCreditNoteId: "29394", siigoNumber: "NC-1-123" });
  });
  it("rechaza ids que no son un entero positivo de Provet, números largos y campos de más", () => {
    for (const bad of ["", "0", "012", "-5", "1.5", "abc", "11260011579 ", 29394]) expect(outsideMarkBodySchema.safeParse({ provetCreditNoteId: bad }).success).toBe(false);
    expect(outsideMarkBodySchema.safeParse({ provetCreditNoteId: "1", siigoNumber: "x".repeat(41) }).success).toBe(false);
    expect(outsideMarkBodySchema.safeParse({ provetCreditNoteId: "1", extra: 1 }).success).toBe(false);
  });
  it("un número de Siigo vacío se trata como ausente", () => {
    expect(outsideMarkBodySchema.parse({ provetCreditNoteId: "1", siigoNumber: "   " })).toEqual({ provetCreditNoteId: "1" });
  });
});

describe("respuestas", () => {
  const at = new Date("2026-11-21T15:00:00.000Z");
  it("marcar: 200 con quién y cuándo; ya marcada ⇒ 200 con la primera persona", () => {
    expect(markOutcome({ marked_at: at, marked_name: "Ana", fresh: true })).toEqual({ status: 200, body: { markedAt: at.toISOString(), markedBy: "Ana", alreadyMarked: false } });
    expect(markOutcome({ marked_at: at, marked_name: null, fresh: false }).body.alreadyMarked).toBe(true);
  });
  it("marcar sin fila leída es un error, no un éxito", () => {
    expect(() => markOutcome(undefined)).toThrow();
  });
  it("deshacer: 200 si había marca, 404 not_marked si no", () => {
    expect(unmarkOutcome(true)).toEqual({ status: 200, body: { unmarked: true } });
    const none = unmarkOutcome(false);
    expect(none.status).toBe(404);
    expect(JSON.stringify(none.body)).toContain("not_marked");
  });
});

describe("auditoría (sin nombres ni números de Siigo)", () => {
  const ex = (status: number | null, response: unknown, request: unknown = { provetCreditNoteId: "29394", siigoNumber: "NC-1-1" }, query?: Record<string, string>) =>
    ({ request, status, response, query }) as never;
  it("marcar ok / ya marcada / rechazada / excepción", () => {
    expect(describeOutsideMark(ex(200, { alreadyMarked: false }))).toMatchObject({ event: "credit_note.mark_outside", outcome: "ok", code: "marked", related_id: "29394", consultation_id: null });
    expect(describeOutsideMark(ex(200, { alreadyMarked: true }))).toMatchObject({ outcome: "ok", code: "already_marked" });
    expect(describeOutsideMark(ex(400, { error: { code: "invalid_credit_note_id" } }, { provetCreditNoteId: "x" }))).toMatchObject({ outcome: "blocked", code: "invalid_credit_note_id", related_id: null });
    expect(describeOutsideMark(ex(503, { error: { code: "database_unavailable" } }))).toMatchObject({ outcome: "failed", code: "database_unavailable" });
    expect(describeOutsideMark(ex(null, null))).toMatchObject({ outcome: "uncertain", code: "unhandled_exception" });
  });
  it("nunca guarda el número de Siigo ni detail", () => {
    expect(JSON.stringify(describeOutsideMark(ex(200, { alreadyMarked: false })))).not.toContain("NC-1-1");
    expect(describeOutsideMark(ex(200, { alreadyMarked: false }))).not.toHaveProperty("detail");
  });
  it("deshacer lee el id del query", () => {
    expect(describeOutsideUnmark(ex(200, { unmarked: true }, undefined, { provetCreditNoteId: "29394" }))).toMatchObject({ event: "credit_note.unmark_outside", outcome: "ok", code: "unmarked", related_id: "29394" });
    expect(describeOutsideUnmark(ex(404, { error: { code: "not_marked" } }, undefined, { provetCreditNoteId: "29394" }))).toMatchObject({ outcome: "blocked", code: "not_marked" });
  });
});

describe("mensajes en español", () => {
  it("ningún mensaje deja pasar un código crudo", () => {
    for (const status of [null, 400, 401, 404, 429, 500, 503]) expect(outsideMarkFailureMessage(status, null, "marcar")).toMatch(/[a-záéíóú]{4}/i);
    expect(outsideMarkFailureMessage(503, { error: { message: "No se pudo marcar: la base de datos no respondió." } }, "marcar")).toContain("base de datos");
  });
});
