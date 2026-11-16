import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from "vitest";

const { store, audit } = vi.hoisted(() => ({
  store: { result: undefined as unknown, fail: false, calls: [] as [string, string][] },
  audit: { events: [] as Record<string, unknown>[], inflight: [] as Promise<unknown>[] },
}));
vi.mock("@/services/creditReceiptStore", () => ({
  confirmCreditReceipt: vi.fn(async (invoiceId: string, userId: string) => {
    store.calls.push([invoiceId, userId]);
    if (store.fail) throw new Error("network blip");
    return store.result;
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

import { POST } from "./route";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, anonymousRequest, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

const AT = new Date("2026-11-16T20:00:00.000Z");
let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(EMPLOYEE_SESSION);
});
beforeEach(() => {
  store.result = undefined;
  store.fail = false;
  store.calls = [];
  audit.events = [];
  audit.inflight = [];
});
// Every request with a session schedules its audit event with `after()` and nobody awaits it: a late one would land in
// the NEXT test's `audit.events` (seen as an extra `invalid_invoice_id` event). Drain them before the reset.
afterEach(async () => {
  await Promise.allSettled(audit.inflight.splice(0));
});

const call = (id: string, c: string | null = cookie) => {
  const url = `http://localhost/api/invoice-history/${encodeURIComponent(id)}/receipt`;
  const req = c ? requestWithCookie(url, c, { method: "POST" }) : anonymousRequest(url, { method: "POST" });
  return POST(req, { params: Promise.resolve({ invoiceId: id }) });
};

describe("POST /api/invoice-history/[invoiceId]/receipt (P4/A2 «Recibo hecho»)", () => {
  it("sin sesión ⇒ 401 y no toca la base", async () => {
    expect((await call("FV-1", null)).status).toBe(401);
    expect(store.calls).toEqual([]);
  });

  it("id vacío ⇒ 400", async () => {
    expect((await call("   ")).status).toBe(400);
    expect(store.calls).toEqual([]);
  });

  it("cualquier sesión (recepción incluida) marca, con su propio id de usuario; queda auditado", async () => {
    store.result = { payment_mode: "credito", before: null, after: AT };
    const res = await call("FV-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ invoiceId: "FV-1", receiptConfirmedAt: AT.toISOString(), alreadyConfirmed: false });
    expect(store.calls).toEqual([["FV-1", FIXTURE_STAFF_IDS.employee]]);
    await Promise.all(audit.inflight);
    expect(audit.events).toEqual([expect.objectContaining({ event: "invoice.receipt_confirmed", outcome: "ok", document_id: "FV-1" })]);
  });

  it("factura que no es a crédito ⇒ 409; inexistente ⇒ 404", async () => {
    store.result = { payment_mode: "contado", before: null, after: null };
    expect((await call("FV-1")).status).toBe(409);
    store.result = undefined;
    expect((await call("FV-404")).status).toBe(404);
  });

  it("base caída ⇒ 503 en español, nunca un 200", async () => {
    store.fail = true;
    const res = await call("FV-1");
    expect(res.status).toBe(503);
    expect((await res.json()).error.message).toMatch(/base de datos/);
  });
});
