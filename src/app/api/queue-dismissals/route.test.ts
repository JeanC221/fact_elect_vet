import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from "vitest";

/**
 * Plan V · V3.2 — `POST /api/queue-dismissals` («Ya está en Siigo») y
 * `DELETE /api/queue-dismissals?documentKey=…` («Volver a la lista»). El
 * servicio se simula (su SQL corre en `queueDismissals.pg.test.ts`).
 */

const { store, audit } = vi.hoisted(() => ({
  store: { dismiss: undefined as unknown, restore: undefined as unknown, fail: false, calls: [] as [string, string, string][] },
  audit: { events: [] as Record<string, unknown>[], inflight: [] as Promise<unknown>[] },
}));
vi.mock("@/services/queueDismissals", () => ({
  dismissQueueRow: vi.fn(async (key: string, userId: string) => {
    store.calls.push(["dismiss", key, userId]);
    if (store.fail) throw new Error("network blip");
    return store.dismiss;
  }),
  restoreQueueRow: vi.fn(async (key: string, userId: string) => {
    store.calls.push(["restore", key, userId]);
    if (store.fail) throw new Error("network blip");
    return store.restore;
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
import {
  TEST_JWT_SECRET,
  EMPLOYEE_SESSION,
  ADMIN_SESSION,
  FIXTURE_STAFF_IDS,
  anonymousRequest,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

const KEY = "11260000123";
const AT = new Date("2026-11-20T15:30:00.000Z");
const URL_BASE = "http://localhost/api/queue-dismissals";
let employee: string;
let admin: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
  admin = await issueSessionCookie(ADMIN_SESSION);
});
beforeEach(() => {
  store.dismiss = undefined;
  store.restore = undefined;
  store.fail = false;
  store.calls = [];
  audit.events = [];
  audit.inflight = [];
});
afterEach(async () => {
  await Promise.allSettled(audit.inflight.splice(0));
});

const post = (body: unknown, c: string | null = admin) => {
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) };
  return POST(c ? requestWithCookie(URL_BASE, c, init) : anonymousRequest(URL_BASE, init));
};
const del = (query: string, c: string | null = admin) => {
  const url = `${URL_BASE}${query}`;
  return DELETE(c ? requestWithCookie(url, c, { method: "DELETE" }) : anonymousRequest(url, { method: "DELETE" }));
};

describe("solo administración descarta y restaura («Ya está en Siigo» / «Volver a la lista»)", () => {
  it("un empleado recibe 403 en POST y en DELETE, sin tocar la base y sin auditar", async () => {
    store.dismiss = { dismissed_at: AT, dismissed_name: "Recepción", fresh: true };
    store.restore = { restored_at: AT };
    const posted = await post({ documentKey: KEY }, employee);
    const deleted = await del(`?documentKey=${KEY}`, employee);
    expect(posted.status).toBe(403);
    expect(deleted.status).toBe(403);
    expect(await posted.json()).toEqual({ error: { code: "forbidden", message: expect.any(String) } });
    await Promise.all(audit.inflight);
    expect(store.calls).toEqual([]);
  });
});

describe("POST /api/queue-dismissals («Ya está en Siigo»)", () => {
  it("sin sesión ⇒ 401, no toca la base y no audita", async () => {
    expect((await post({ documentKey: KEY }, null)).status).toBe(401);
    await Promise.all(audit.inflight);
    expect(store.calls).toEqual([]);
    expect(audit.events).toEqual([]);
  });

  it.each([
    ["id de consulta", { documentKey: "5321" }],
    ["borrador", { documentKey: "borrador-77" }],
    ["consulta-<id>", { documentKey: "consulta-5321" }],
    ["número como JSON number", { documentKey: 11260000123 }],
    ["sin clave", {}],
    ["no es JSON", "{"],
  ])("%s ⇒ 400 en español, sin tocar la base", async (_name, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "invalid_document_key", message: expect.stringMatching(/número de factura/) } });
    expect(store.calls).toEqual([]);
  });

  it("el administrador descarta con SU id; responde la clave, la fecha y quién; queda auditado", async () => {
    store.dismiss = { dismissed_at: AT, dismissed_name: "Recepción", fresh: true };
    const res = await post({ documentKey: KEY });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ documentKey: KEY, dismissedAt: AT.toISOString(), dismissedBy: "Recepción", alreadyDismissed: false });
    expect(store.calls).toEqual([["dismiss", KEY, FIXTURE_STAFF_IDS.admin]]);
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([
      expect.objectContaining({ event: "queue.dismiss", outcome: "ok", code: "dismissed", consultation_id: KEY, actor_user_id: FIXTURE_STAFF_IDS.admin }),
    ]);
  });

  it("ya descartada por otro ⇒ 200 idempotente con la persona original", async () => {
    store.dismiss = { dismissed_at: AT, dismissed_name: "Andrea", fresh: false };
    const res = await post({ documentKey: KEY });
    expect(await res.json()).toMatchObject({ dismissedBy: "Andrea", alreadyDismissed: true });
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([expect.objectContaining({ event: "queue.dismiss", code: "already_dismissed", actor_user_id: FIXTURE_STAFF_IDS.admin })]);
  });

  it.each(["emitted", "pending", "unknown", "annulling"])(
    "V3.3 — claim %s en la factura ⇒ 409 queue_row_claimed en español, sin descartar; auditado como blocked",
    async (status) => {
      store.dismiss = { blockedBy: status };
      const res = await post({ documentKey: KEY });
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: { code: "queue_row_claimed", message: expect.stringMatching(/no se puede descartar|antes de descartarla/) } });
      await Promise.all(audit.inflight);
      expect(audit.events).toEqual([
        expect.objectContaining({ event: "queue.dismiss", outcome: "blocked", code: "queue_row_claimed", http_status: 409, consultation_id: KEY }),
      ]);
    },
  );

  it("la base no responde ⇒ 503 en español, nunca el error crudo; auditado como failed", async () => {
    store.fail = true;
    const res = await post({ documentKey: KEY });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ error: { code: "database_unavailable", message: expect.stringMatching(/base de datos/) } });
    expect(JSON.stringify(body)).not.toMatch(/blip/);
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([expect.objectContaining({ event: "queue.dismiss", outcome: "failed", http_status: 503 })]);
  });
});

describe("DELETE /api/queue-dismissals?documentKey=… («Volver a la lista»)", () => {
  it("sin sesión ⇒ 401", async () => {
    expect((await del(`?documentKey=${KEY}`, null)).status).toBe(401);
    expect(store.calls).toEqual([]);
  });

  it.each([[""], ["?documentKey="], ["?documentKey=5321"], ["?documentKey=borrador-77"]])("clave inválida (%s) ⇒ 400", async (q) => {
    expect((await del(q)).status).toBe(400);
    expect(store.calls).toEqual([]);
  });

  it("restaura con el id de la sesión y queda auditado", async () => {
    store.restore = { restored_at: AT, fresh: true };
    const res = await del(`?documentKey=${KEY}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ documentKey: KEY, restoredAt: AT.toISOString(), alreadyRestored: false });
    expect(store.calls).toEqual([["restore", KEY, FIXTURE_STAFF_IDS.admin]]);
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([
      expect.objectContaining({ event: "queue.restore", outcome: "ok", code: "restored", consultation_id: KEY, actor_user_id: FIXTURE_STAFF_IDS.admin }),
    ]);
  });

  it("nunca descartada ⇒ 404 not_dismissed en español", async () => {
    const res = await del(`?documentKey=${KEY}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_dismissed", message: expect.stringMatching(/no está descartada/) } });
  });

  it("la base no responde ⇒ 503", async () => {
    store.fail = true;
    expect((await del(`?documentKey=${KEY}`)).status).toBe(503);
  });
});
