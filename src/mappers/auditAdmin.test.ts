import { describe, it, expect } from "vitest";
import {
  parseAuditResponse,
  buildAuditQuery,
  mergeAuditPages,
  formatAuditTime,
  describeAuditContext,
  describeAuditOutcome,
  describeAuditRole,
  auditOutcomeTone,
  auditErrorMessage,
  AUDIT_EVENT_FILTERS,
  AUDIT_EVENT_LABELS,
  describeAuditEvent,
  auditOutcomeLabel,
  auditActorLabel,
  describeAuditSubject,
  describeAuditTechnical,
  type AuditEventWire,
} from "./auditAdmin";

const ev = (over: Partial<AuditEventWire> = {}): AuditEventWire => ({
  id: "5", occurredAt: "2026-10-04T15:30:00.000Z", event: "invoice.emit", outcome: "ok", actorRole: "employee",
  httpStatus: 200, code: null, consultationId: "77", documentId: null, relatedId: null, amountCents: 11900, detail: null,
  ...over,
});

describe("auditAdmin (task 3.11)", () => {
  it("parses a valid body, including an empty page", () => {
    expect(parseAuditResponse({ events: [ev()], count: 1, nextCursor: "5" })?.events).toHaveLength(1);
    expect(parseAuditResponse({ events: [], count: 0, nextCursor: null })?.events).toEqual([]);
  });

  it("returns null, never an empty list, for an unexpected body", () => {
    expect(parseAuditResponse(null)).toBeNull();
    expect(parseAuditResponse({ count: 0, nextCursor: null })).toBeNull();
    expect(parseAuditResponse({ error: { code: "audit_unavailable" } })).toBeNull();
    expect(parseAuditResponse({ events: [{ id: "x" }], count: 1, nextCursor: null })).toBeNull();
    expect(parseAuditResponse({ events: [ev({ occurredAt: "no-date" })], count: 1, nextCursor: null })).toBeNull();
  });

  it("builds a query with only the filled filters", () => {
    expect(buildAuditQuery({})).toBe("");
    expect(buildAuditQuery({ event: "", consultationId: "  " })).toBe("");
    expect(buildAuditQuery({ event: "claim", consultationId: " 77 " }, "9")).toBe("?event=claim&consultationId=77&before=9");
    expect(buildAuditQuery({ consultationId: "a&b" })).toBe("?consultationId=a%26b");
  });

  it("merges pages without duplicating ids", () => {
    const merged = mergeAuditPages([ev({ id: "5" })], [ev({ id: "5" }), ev({ id: "4" })]);
    expect(merged.map((e) => e.id)).toEqual(["5", "4"]);
  });

  it("formats time in America/Bogota", () => {
    expect(formatAuditTime("2026-10-04T15:30:00.000Z")).toContain("10:30");
    expect(formatAuditTime("garbage")).toBe("garbage");
  });

  it("words outcomes, roles and tones, with a cautious fallback", () => {
    expect(describeAuditOutcome("uncertain")).toBe("incierto");
    expect(describeAuditOutcome("x")).toBe("x");
    expect(describeAuditRole("employee")).toBe("empleado");
    expect(auditOutcomeTone("ok")).toBe("accepted");
    expect(auditOutcomeTone("blocked")).toBe("rejected");
    expect(auditOutcomeTone("novel")).toBe("draft");
  });

  it("V2.5: un número de factura de Provet se muestra como «factura <número>»; un id anterior sigue como «consulta #id»", () => {
    expect(describeAuditContext(ev({ consultationId: "11260004512" }))).toBe("factura 11260004512 · $119 · HTTP 200");
    expect(describeAuditSubject(ev({ consultationId: "11260004512" }))).toBe("factura 11260004512 · $ 119");
  });
  it("V2.5: el filtro por número acepta «#», espacios y puntos pegados; el resto va como se escribió", () => {
    expect(buildAuditQuery({ consultationId: " #1126-0004 512 " })).toBe("?consultationId=11260004512");
    expect(buildAuditQuery({ consultationId: "borrador-4" })).toBe("?consultationId=borrador-4");
  });

  it("describes the context line", () => {
    expect(describeAuditContext(ev())).toBe("consulta #77 · $119 · HTTP 200");
    expect(describeAuditContext(ev({ consultationId: null, httpStatus: null, amountCents: null, code: "Rejected", detail: { persisted: true } })))
      .toBe("Rejected · persisted: true");
    expect(describeAuditContext(ev({ consultationId: null, httpStatus: null, amountCents: null }))).toBe("");
  });

  it("words each error status", () => {
    expect(auditErrorMessage(401)).toContain("sesión");
    expect(auditErrorMessage(403)).toContain("administración");
    expect(auditErrorMessage(400)).toContain("filtros");
    expect(auditErrorMessage(503)).toContain("a medias");
  });

  it("T14 14.18b: nombra cada evento en español y deja el id desconocido tal cual", () => {
    expect(describeAuditEvent("invoice.emit")).toBe("Factura emitida");
    expect(describeAuditEvent("claim.admin_release")).toBe("Consulta desbloqueada");
    expect(describeAuditEvent("config.emission_mode")).toBe("Cambio de modo de emisión");
    expect(describeAuditEvent("auth.login")).toBe("Inicio de sesión");
    expect(describeAuditEvent("algo.nuevo")).toBe("algo.nuevo");
    // ningún nombre se parece a su id interno
    for (const [id, label] of Object.entries(AUDIT_EVENT_LABELS)) expect(label).not.toBe(id);
  });

  it("T14 14.18b: resultado y rol para la tabla; contexto legible aparte del detalle técnico", () => {
    expect(auditOutcomeLabel("ok")).toBe("Correcto");
    expect(auditOutcomeLabel("uncertain")).toBe("Sin confirmar");
    expect(auditOutcomeLabel("novel")).toBe("novel");
    expect(auditActorLabel("admin")).toBe("administración");
    expect(auditActorLabel("employee")).toBe("recepción");
    expect(describeAuditSubject(ev())).toBe("consulta #77 · $ 119");
    expect(describeAuditSubject(ev({ consultationId: null, amountCents: null }))).toBe("");
    expect(describeAuditTechnical(ev())).toBe("HTTP 200");
    expect(describeAuditTechnical(ev({ httpStatus: null, code: "refused_in_flight", detail: { persisted: true } }))).toBe("refused_in_flight · persisted: true");
    expect(describeAuditTechnical(ev({ httpStatus: null }))).toBe("");
  });

  it("T14 14.18b: el filtro dice «Desbloqueos» (el mismo verbo que el botón)", () => {
    const labels = AUDIT_EVENT_FILTERS.map((f) => f.label);
    expect(labels).toContain("Desbloqueos de factura");
    expect(labels.join("|")).not.toContain("Liberaciones");
  });
});
