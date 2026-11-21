import { describe, expect, it } from "vitest";
import { dianPendingNote, rejectionNote, rejectionPreview } from "@/mappers/dianStateNote";

const NOW = new Date("2026-11-21T12:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60_000, H = 3_600_000;
const draft = (emittedMs: number, checkedMs: number | null, stampRequested: boolean | undefined = true) =>
  ({ status: "Draft" as const, stampRequested, emittedAt: ago(emittedMs), dianCheckedAt: checkedMs === null ? undefined : ago(checkedMs) });

describe("H-04 — «Esperando respuesta»", () => {
  it("nunca consultada, menos de 1 h", () => {
    expect(dianPendingNote(draft(10 * MIN, null), NOW)).toEqual({ tone: "muted", text: "Aún sin consultar · la app pregunta sola en pocos minutos" });
  });
  it("consultada, menos de 1 h: dice hace cuánto", () => {
    expect(dianPendingNote(draft(20 * MIN, 4 * MIN), NOW)).toEqual({ tone: "muted", text: "Consultada hace 4 min · la app vuelve a preguntar sola" });
  });
  it("más de 1 h: avisa a administración (ámbar), aunque se haya consultado hace poco", () => {
    expect(dianPendingNote(draft(2 * H, 50 * MIN), NOW)).toEqual({ tone: "warn", text: "Más de 1 h sin respuesta · avise al área que corresponde" });
    expect(dianPendingNote(draft(H, 1 * MIN), NOW)?.tone).toBe("muted"); // exactamente 1 h todavía no es «más de»
  });
  it("72 h o más: la app dejó de preguntar y dice qué hacer", () => {
    expect(dianPendingNote(draft(72 * H, 26 * H), NOW)).toEqual({ tone: "warn", text: "Más de 72 h sin respuesta. La app dejó de preguntar: revise la factura en Siigo Nube con el área que corresponde." });
    expect(dianPendingNote(draft(72 * H - MIN, 26 * H), NOW)?.text).toContain("Más de 1 h");
  });
  it("sin envío pedido la app NO pregunta sola: no lo promete, queda la nota de antes", () => {
    expect(dianPendingNote(draft(10 * MIN, null, false), NOW)).toBeNull();
    expect(dianPendingNote(draft(10 * MIN, 4 * MIN, false), NOW)).toEqual({ tone: "muted", text: "consultada hace 4 min" });
  });
  it("otros estados no llevan esta nota", () => {
    expect(dianPendingNote({ status: "Accepted", stampRequested: true, emittedAt: ago(5 * MIN) }, NOW)).toBeNull();
  });
});

describe("H-04 — «Rechazada»", () => {
  const msg = "Rechazo FAJ21: el NIT del adquirente no está registrado en la DIAN o no coincide con el nombre.\nVerifique el número.";
  it("motivo abierto: nada extra (la caja ya lo dice)", () => {
    expect(rejectionNote({ status: "Rejected", dianErrors: msg }, true)).toBeNull();
  });
  it("motivo oculto: el principio del mensaje, sin reescribirlo", () => {
    const n = rejectionNote({ status: "Rejected", dianErrors: msg }, false)!;
    expect(n.tone).toBe("err");
    expect(n.text).toBe("Rechazo FAJ21: el NIT del adquirente no está registrado en la DIAN o no coincide…");
  });
  it("sin mensaje de la DIAN: lo dice, sin inventar causa", () => {
    expect(rejectionNote({ status: "Rejected", dianErrors: undefined }, false)).toEqual({ tone: "err", text: "La DIAN no dio un motivo. Revise la factura en Siigo Nube." });
    expect(rejectionNote({ status: "Rejected", dianErrors: "  \n " }, true)?.tone).toBe("err");
  });
  it("otros estados no", () => {
    expect(rejectionNote({ status: "Draft", dianErrors: "x" }, false)).toBeNull();
  });
  it("rejectionPreview: primera línea con texto; un mensaje corto queda entero", () => {
    expect(rejectionPreview("\n  Dato inválido  \nsegunda")).toBe("Dato inválido");
    expect(rejectionPreview("a".repeat(80))).toBe("a".repeat(80));
    expect(rejectionPreview("a".repeat(81))).toBe(`${"a".repeat(80)}…`);
  });
});
