import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { freezeDeep } from "./queueReadCache";
import { SRC, allApiRoutes, reachableFrom } from "@/test/importGraph";

/**
 * Task 2.15 — emission routes re-read Provet on every request (C-18/C-19):
 * none may reach the queue cache, directly or through another module. Checked
 * the other way round so a new route is covered too: ONLY the queue route may.
 */
const QUEUE_ROUTE = "app/api/consultations/route.ts";
// M.13: the credit-note queue is a read-only queue too; its own cache (`creditNoteQueueCache`) is queue-only.
const CREDIT_NOTE_QUEUE_ROUTE = "app/api/credit-note-queue/route.ts";
const EMISSION_ROUTES = [
  "app/api/invoices/route.ts",
  "app/api/credit-notes/route.ts",
  "app/api/partial-credit-notes/route.ts",
  "app/api/annulment-detector/route.ts",
];
const OTHER_ROUTES = allApiRoutes().filter((r) => r !== QUEUE_ROUTE && r !== CREDIT_NOTE_QUEUE_ROUTE);
// Corte C: the per-invoice `/invoicerow/` cache is queue-only too.
const CACHE_MODULES = ["services/queueReadCache.ts", "services/ttlFlight.ts", "services/invoiceRowCache.ts", "services/creditNoteQueueCache.ts"].map((p) => resolve(SRC, p));
/**
 * T8 (8.6): every route now reaches `ttlFlight.ts` through the 60 s
 * `staff_users` cache (`routeGuard` → `verifySession` → `staffUserStore`),
 * which holds no Provet data. That one path is skipped; any other way of
 * reaching the primitive still fails.
 */
const ALLOWED_TTL_USERS = ["services/staffUserStore.ts"].map((p) => resolve(SRC, p));

describe("queueReadCache — only the queue route uses it (2.15)", () => {
  it("every emission route is among the routes checked", () => {
    expect(OTHER_ROUTES).toEqual(expect.arrayContaining(EMISSION_ROUTES));
  });

  it.each(OTHER_ROUTES)("%s does not import the queue cache, even transitively", (route) => {
    const reached = reachableFrom(resolve(SRC, route), ALLOWED_TTL_USERS);
    expect(reached.size).toBeGreaterThan(1); // the walker really followed imports
    for (const mod of CACHE_MODULES) expect(reached.has(mod)).toBe(false);
  });

  it("the queue route does import it (the walker can see it)", () => {
    expect(reachableFrom(resolve(SRC, QUEUE_ROUTE)).has(CACHE_MODULES[0])).toBe(true);
    expect(reachableFrom(resolve(SRC, QUEUE_ROUTE)).has(CACHE_MODULES[2])).toBe(true);
    expect(reachableFrom(resolve(SRC, CREDIT_NOTE_QUEUE_ROUTE)).has(CACHE_MODULES[3])).toBe(true);
  });

  it("the credit-note queue route does not reach the consultation queue cache (separate instances)", () => {
    expect(reachableFrom(resolve(SRC, CREDIT_NOTE_QUEUE_ROUTE)).has(CACHE_MODULES[0])).toBe(false);
  });
});

describe("freezeDeep", () => {
  it("freezes the payload, its rows and their nested values", () => {
    const p = freezeDeep({ rows: [{ id: "7", items: [{ n: 1 }] }], provetConsultations: 1 });
    expect(Object.isFrozen(p)).toBe(true);
    expect(Object.isFrozen(p.rows)).toBe(true);
    expect(Object.isFrozen(p.rows[0])).toBe(true);
    expect(Object.isFrozen(p.rows[0].items[0])).toBe(true);
    expect(() => {
      (p.rows[0] as { id: string }).id = "8";
    }).toThrow(TypeError);
  });
});
