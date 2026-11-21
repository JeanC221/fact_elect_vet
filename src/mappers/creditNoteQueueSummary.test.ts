import { describe, expect, it } from "vitest";
import { businessDayDeadline, businessDaysElapsed } from "@/mappers/creditNoteBusinessDays";
import {
  creditNoteDueLabel,
  creditNoteQueueNotice,
  creditNoteQueueSummary,
  creditNoteStateNote,
  originDateLabel,
  refreshAgeLabel,
} from "@/mappers/creditNoteQueueSummary";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";

const item = (over: Partial<CreditNoteQueueItem> = {}): CreditNoteQueueItem => ({
  provetCreditNoteId: "1", consultationId: "7", documentKey: "11260011579", originKind: "consultation", state: "ready", message: "Lista para emitir.",
  siigoInvoiceId: "G", totalCents: 100, lines: [], suggestedReason: 1, detectedAt: "2026-11-16T15:00:00Z", businessDaysPending: 1, alert: "pending", invoicePaymentMode: "contado", ...over,
});

describe("#7 · fecha límite = el día hábil en que la alerta se pone vencida", () => {
  it("lunes 16-nov (Bogotá) + 3 días hábiles = jueves 19-nov", () => {
    const due = businessDayDeadline(new Date("2026-11-16T15:00:00Z"), 3);
    expect(businessDaysElapsed(new Date("2026-11-16T15:00:00Z"), due)).toBe(3);
    expect(businessDaysElapsed(new Date("2026-11-16T15:00:00Z"), new Date(due.getTime() - 24 * 3600_000))).toBe(2);
  });
  it("salta el fin de semana: jueves 19 + 3 = martes 24-nov", () => {
    const from = new Date("2026-11-19T15:00:00Z");
    const due = businessDayDeadline(from, 3);
    expect(businessDaysElapsed(from, due)).toBe(3);
    expect(creditNoteDueLabel(item({ detectedAt: from.toISOString() }), 3, new Date("2026-11-20T15:00:00Z"))).toBe("Vence mar 24-nov");
  });
  it("una nota detectada a las 22:00 de Bogotá cuenta el día de Bogotá, no el de UTC", () => {
    const from = new Date("2026-11-20T03:30:00Z"); // 19-nov 22:30 en Bogotá
    expect(creditNoteDueLabel(item({ detectedAt: from.toISOString() }), 3, new Date("2026-11-20T15:00:00Z"))).toBe("Vence mar 24-nov");
  });
  it("pasada: «Venció»; hoy: «Vence hoy»; sin fecha o ilegible: null", () => {
    const detectedAt = "2026-11-12T15:00:00Z"; // jueves; vence el martes 17-nov
    expect(creditNoteDueLabel(item({ detectedAt }), 3, new Date("2026-11-19T15:00:00Z"))).toBe("Venció mar 17-nov");
    expect(creditNoteDueLabel(item({ detectedAt }), 3, new Date("2026-11-17T15:00:00Z"))).toBe("Vence hoy");
    expect(creditNoteDueLabel(item({ detectedAt: null }), 3, new Date())).toBeNull();
    expect(creditNoteDueLabel(item({ detectedAt: "no es fecha" }), 3, new Date())).toBeNull();
  });
  it("rechaza un umbral no positivo", () => {
    expect(() => businessDayDeadline(new Date(), 0)).toThrow(RangeError);
  });
});

describe("NP4 · chips según la forma de pago de cada factura (H7)", () => {
  it("una lista o una total a crédito no cuenta como «lista para emitir» ni «por revisar»: chip propio", () => {
    const chips = creditNoteQueueSummary([
      item({ provetCreditNoteId: "1", state: "ready", invoicePaymentMode: "credito" }),
      item({ provetCreditNoteId: "2", state: "full_reversal", invoicePaymentMode: "credito" }),
      item({ provetCreditNoteId: "3", state: "ready", invoicePaymentMode: "contado" }),
    ]);
    expect(chips.map((c) => [c.key, c.label, c.tone])).toEqual([
      ["ready", "1 lista para emitir", "ok"],
      ["credit", "2 a crédito: hacer en Siigo Nube", "neutral"],
    ]);
  });
  it("forma de pago sin confirmar: no es «lista», va a «por revisar»", () => {
    const chips = creditNoteQueueSummary([item({ state: "ready", invoicePaymentMode: "unknown" })]);
    expect(chips.map((c) => c.label)).toEqual(["0 listas para emitir", "1 por revisar"]);
  });
  it("una a crédito marcada «Ya la hice en Siigo» no cuenta", () => {
    expect(creditNoteQueueSummary([item({ state: "ready", invoicePaymentMode: "credito", outsideMarked: true })])).toEqual([]);
  });
});

describe("NP4 · aviso sobre la tabla según el modo actual (decisión 5)", () => {
  it("contado: el aviso de hoy, sin cambios", () => {
    expect(creditNoteQueueNotice(3, "contado")).toBe("Hay que emitir la nota crédito antes de 3 días hábiles.");
    expect(creditNoteQueueNotice(3, undefined)).toBe("Hay que emitir la nota crédito antes de 3 días hábiles.");
  });
  it("crédito: suma el modo actual y qué hacer", () => {
    expect(creditNoteQueueNotice(3, "credito")).toBe(
      "Hay que emitir la nota crédito antes de 3 días hábiles. Modo actual: crédito. Las notas de facturas a crédito se hacen en Siigo Nube con el área que corresponde; márquelas con «Ya la hice en Siigo».",
    );
  });
});

describe("#4 · conteos del encabezado", () => {
  it("separa vencidas, listas, falta la factura, Siigo y por revisar; solo muestra lo que hay (listas siempre)", () => {
    const chips = creditNoteQueueSummary([
      item({ provetCreditNoteId: "1", state: "outside_app", alert: "overdue" }),
      item({ provetCreditNoteId: "2", state: "needs_invoice" }),
    ]);
    expect(chips.map((c) => [c.key, c.label, c.tone])).toEqual([
      ["overdue", "1 vencida", "danger"],
      ["ready", "0 listas para emitir", "neutral"],
      ["needs_invoice", "1 espera la factura", "warn"],
      ["outside_app", "1 para hacer en Siigo Nube", "neutral"],
    ]);
  });
  it("plurales y «por revisar» agrupa los demás estados", () => {
    const states = ["ready", "ready", "invalid", "unknown", "full_reversal"] as const;
    const chips = creditNoteQueueSummary(states.map((state, i) => item({ provetCreditNoteId: String(i), state })));
    expect(chips.map((c) => c.label)).toEqual(["2 listas para emitir", "3 por revisar"]);
    expect(creditNoteQueueSummary([item({ state: "ready" })])[0].label).toBe("1 lista para emitir");
  });
  it("las marcadas como hechas en Siigo no cuentan en ningún chip", () => {
    const chips = creditNoteQueueSummary([item({ state: "outside_app", alert: "overdue", outsideMarked: true }), item({ provetCreditNoteId: "2", state: "ready" })]);
    expect(chips.map((c) => c.label)).toEqual(["1 lista para emitir"]);
    expect(creditNoteQueueSummary([item({ state: "outside_app", outsideMarked: true })])).toEqual([]);
  });
  it("sin filas no hay chips", () => {
    expect(creditNoteQueueSummary([])).toEqual([]);
  });
});

describe("#6 · nota corta del estado", () => {
  it("anterior al inicio: una línea corta, no la frase larga", () => {
    const note = creditNoteStateNote(item({ state: "outside_app", message: "La factura de la consulta #17150 es anterior al inicio de la app (se facturó en Siigo Nube). Haga la nota crédito allí." }));
    expect(note).toBe("Se facturó antes de usar la app.");
  });
  it("los demás estados conservan el mensaje; «lista» no lleva nota", () => {
    expect(creditNoteStateNote(item({ state: "needs_invoice", message: "Facture primero la consulta #17212." }))).toBe("Facture primero la consulta #17212.");
    expect(creditNoteStateNote(item({ state: "ready" }))).toBeNull();
  });
});

describe("#5 · fecha de la factura original", () => {
  it("día de Bogotá, «12-nov-2026»; null si falta o es ilegible", () => {
    expect(originDateLabel("2026-11-12T15:00:00Z")).toBe("12-nov-2026");
    expect(originDateLabel("2026-11-13T03:00:00Z")).toBe("12-nov-2026");
    expect(originDateLabel(null)).toBeNull();
    expect(originDateLabel(undefined)).toBeNull();
    expect(originDateLabel("xx")).toBeNull();
  });
});

describe("#9 · antigüedad de la lista", () => {
  const t = Date.parse("2026-11-21T15:00:00Z");
  it("segundos, minutos y horas", () => {
    expect(refreshAgeLabel(t - 20_000, t)).toBe("Actualizado hace unos segundos");
    expect(refreshAgeLabel(t - 2 * 60_000, t)).toBe("Actualizado hace 2 min");
    expect(refreshAgeLabel(t - 125 * 60_000, t)).toBe("Actualizado hace 2 h");
  });
  it("un reloj adelantado no da un número negativo", () => {
    expect(refreshAgeLabel(t + 5_000, t)).toBe("Actualizado hace unos segundos");
  });
});
