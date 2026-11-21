import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from "vitest";

/** `POST` / `DELETE /api/credit-note-outside-marks` («Ya la hice en Siigo» / deshacer). El servicio se simula. */

const { store, audit } = vi.hoisted(() => ({
  store: { mark: undefined as unknown, deleted: true, fail: false, calls: [] as unknown[][] },
  audit: { events: [] as Record<string, unknown>[], inflight: [] as Promise<unknown>[] },
}));
vi.mock("@/services/creditNoteOutsideMarks", () => ({
  markCreditNoteOutside: vi.fn(async (id: string, userId: string, siigo: string | null) => {
    store.calls.push(["mark", id, userId, siigo]);
    if (store.fail) throw new Error("network blip");
    return store.mark;
  }),
  unmarkCreditNoteOutside: vi.fn(async (id: string) => {
    store.calls.push(["unmark", id]);
    if (store.fail) throw new Error("network blip");
    return store.deleted;
  }),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    audit.inflight.push(task());
  },
}));
vi.mock("@/services/auditLog", () => ({
  writeAuditEvent: vi.fn(async (event: Record<string, unknown>) => {
    audit.events.push(event);
  }),
}));

import { POST, DELETE } from "./route";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, anonymousRequest, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

const AT = new Date("2026-11-21T15:30:00.000Z");
const URL_BASE = "http://localhost/api/credit-note-outside-marks";
let employee: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
});
beforeEach(() => {
  store.mark = undefined;
  store.deleted = true;
  store.fail = false;
  store.calls = [];
  audit.events = [];
  audit.inflight = [];
});
afterEach(async () => {
  await Promise.allSettled(audit.inflight.splice(0));
});

const post = (body: unknown, c: string | null = employee) => {
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) };
  return POST(c ? requestWithCookie(URL_BASE, c, init) : anonymousRequest(URL_BASE, init));
};
const del = (query: string, c: string | null = employee) => {
  const url = `${URL_BASE}${query}`;
  return DELETE(c ? requestWithCookie(url, c, { method: "DELETE" }) : anonymousRequest(url, { method: "DELETE" }));
};

describe("POST /api/credit-note-outside-marks", () => {
  it("sin sesión ⇒ 401, no toca la base y no audita", async () => {
    expect((await post({ provetCreditNoteId: "29394" }, null)).status).toBe(401);
    await Promise.all(audit.inflight);
    expect(store.calls).toEqual([]);
    expect(audit.events).toEqual([]);
  });

  it.each([
    ["id vacío", { provetCreditNoteId: "" }],
    ["id con cero inicial", { provetCreditNoteId: "0123" }],
    ["id como JSON number", { provetCreditNoteId: 29394 }],
    ["sin id", {}],
    ["no es JSON", "{"],
  ])("%s ⇒ 400 en español, sin tocar la base", async (_n, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "invalid_credit_note_id", message: expect.stringMatching(/devolución/) } });
    expect(store.calls).toEqual([]);
  });

  it("número de Siigo de más de 40 caracteres ⇒ 400 invalid_body", async () => {
    const res = await post({ provetCreditNoteId: "29394", siigoNumber: "x".repeat(41) });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_body");
    expect(store.calls).toEqual([]);
  });

  it("marca con SU id de sesión, guarda el número de Siigo y queda auditado sin ese número", async () => {
    store.mark = { marked_at: AT, marked_name: "Recepción", fresh: true };
    const res = await post({ provetCreditNoteId: "29394", siigoNumber: " NC-1-55 " });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ provetCreditNoteId: "29394", markedAt: AT.toISOString(), markedBy: "Recepción", alreadyMarked: false });
    expect(store.calls).toEqual([["mark", "29394", FIXTURE_STAFF_IDS.employee, "NC-1-55"]]);
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([
      expect.objectContaining({ event: "credit_note.mark_outside", outcome: "ok", code: "marked", related_id: "29394", actor_user_id: FIXTURE_STAFF_IDS.employee }),
    ]);
    expect(JSON.stringify(audit.events)).not.toContain("NC-1-55");
  });

  it("sin número de Siigo guarda null; ya marcada ⇒ 200 idempotente con la persona original", async () => {
    store.mark = { marked_at: AT, marked_name: "Andrea", fresh: false };
    const res = await post({ provetCreditNoteId: "29394" });
    expect(await res.json()).toMatchObject({ markedBy: "Andrea", alreadyMarked: true });
    expect(store.calls).toEqual([["mark", "29394", FIXTURE_STAFF_IDS.employee, null]]);
  });

  it("la base no responde ⇒ 503 en español, nunca el error crudo; auditado como failed", async () => {
    store.fail = true;
    const res = await post({ provetCreditNoteId: "29394" });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ error: { code: "database_unavailable", message: expect.stringMatching(/base de datos/) } });
    expect(JSON.stringify(body)).not.toMatch(/blip/);
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([expect.objectContaining({ event: "credit_note.mark_outside", outcome: "failed", http_status: 503 })]);
  });
});

describe("DELETE /api/credit-note-outside-marks?provetCreditNoteId=…", () => {
  it("sin sesión ⇒ 401; id inválido ⇒ 400", async () => {
    expect((await del("?provetCreditNoteId=29394", null)).status).toBe(401);
    expect((await del("?provetCreditNoteId=abc")).status).toBe(400);
    expect((await del("")).status).toBe(400);
    expect(store.calls).toEqual([]);
  });
  it("deshace y audita; sin marca ⇒ 404 not_marked", async () => {
    const ok = await del("?provetCreditNoteId=29394");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ unmarked: true });
    store.deleted = false;
    const none = await del("?provetCreditNoteId=29394");
    expect(none.status).toBe(404);
    expect((await none.json()).error.code).toBe("not_marked");
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([
      expect.objectContaining({ event: "credit_note.unmark_outside", outcome: "ok", code: "unmarked", related_id: "29394" }),
      expect.objectContaining({ event: "credit_note.unmark_outside", outcome: "blocked", code: "not_marked", http_status: 404 }),
    ]);
  });
  it("la base no responde ⇒ 503 en español", async () => {
    store.fail = true;
    const res = await del("?provetCreditNoteId=29394");
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toMatch(/blip/);
  });
});
