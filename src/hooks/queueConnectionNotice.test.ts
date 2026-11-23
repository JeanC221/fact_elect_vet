import { describe, expect, it } from "vitest";
import { classifyQueueFailure, formatListTime, isConnectionNotice, keepConnectionNotice, type QueueFailure } from "./queueConnectionNotice";

const base: QueueFailure = { thrown: false, status: 502, serverMessage: "Provet /consultation/ falló (HTTP 502).", online: true, lastOkAt: null, hasRows: true, pollSeconds: 20 };

describe("classifyQueueFailure (Q-06, Q-07, M-01…M-03)", () => {
  it("Provet caído: título fijo, texto del servidor solo como detalle técnico", () => {
    const n = classifyQueueFailure({ ...base, lastOkAt: Date.UTC(2026, 9, 20, 15, 41) });
    expect(n.message).toBe("Provet no responde");
    expect(n.detail).toContain("Se muestra la lista de las 10:41");
    expect(n.detail).toContain("cada 20 segundos");
    expect(n.technical).toBe("Provet /consultation/ falló (HTTP 502).");
    expect(n.canRetryNow).toBe(true);
    expect(`${n.message}${n.detail}`).not.toMatch(/HTTP|PROVET_TOKEN_URL/);
  });
  it("variable de entorno ausente también es «Provet no responde»", () => {
    const n = classifyQueueFailure({ ...base, serverMessage: "Variable de entorno PROVET_TOKEN_URL no configurada." });
    expect(n.message).toBe("Provet no responde");
    expect(n.detail).not.toContain("PROVET_TOKEN_URL");
  });
  it("sin internet no culpa a Provet", () => {
    for (const f of [{ thrown: true, status: null, serverMessage: null }, { online: false }]) {
      const n = classifyQueueFailure({ ...base, ...f });
      expect(n.message).toBe("Este equipo no tiene conexión a internet");
      expect(n.detail).toContain("No facture hasta que vuelva la conexión");
      expect(n.detail).not.toContain("Provet no");
    }
  });
  it("429, por estado o por el texto de Provet", () => {
    for (const f of [{ status: 429 }, { status: 502, serverMessage: "Provet /consultation/ falló (HTTP 429)." }]) {
      const n = classifyQueueFailure({ ...base, ...f });
      expect(n.message).toBe("Provet está recibiendo demasiadas solicitudes");
      expect(n.detail).toContain("1 minuto");
      expect(n.canRetryNow).toBeUndefined();
    }
  });
  it("servidor de la app caído (5xx sin cuerpo): error, no culpa a Provet ni al equipo", () => {
    const n = classifyQueueFailure({ ...base, status: 500, serverMessage: null });
    expect(n.message).toBe("El servidor de facturación no responde");
    expect(n.severity).toBe("error");
    expect(n.detail).toContain("No es un problema de este equipo");
  });
  it("401 conserva el texto del servidor (es de 14.7)", () => {
    const n = classifyQueueFailure({ ...base, status: 401, serverMessage: "Sesión requerida." });
    expect(n.message).toBe("Sesión requerida.");
    expect(n.kind).toBe("other");
  });
  it("sin hora conocida no inventa una", () => {
    expect(classifyQueueFailure(base).detail).toContain("última lista guardada");
    expect(classifyQueueFailure({ ...base, hasRows: false }).detail).not.toContain("Se muestra");
  });
  it("hora en Colombia", () => expect(formatListTime(Date.UTC(2026, 9, 20, 15, 41))).toBe("10:41"));
});

describe("keepConnectionNotice / isConnectionNotice (429 de producción 2026-11-17)", () => {
  const notice = classifyQueueFailure({ thrown: false, status: 429, serverMessage: null, online: true, lastOkAt: null, hasRows: false, pollSeconds: 20 });
  it("un aviso de conexión sobrevive al inicio de un reintento: la cola no vuelve a «ya está facturado» mientras se consulta", () => {
    expect(isConnectionNotice(notice)).toBe(true);
    expect(keepConnectionNotice(notice)).toBe(notice);
  });
  it("otros errores o ninguno se limpian al reintentar", () => {
    expect(keepConnectionNotice(null)).toBeNull();
    expect(keepConnectionNotice({ code: "empty_queue", message: "x", severity: "warning", quickAction: "none", retryable: false })).toBeNull();
  });
});
