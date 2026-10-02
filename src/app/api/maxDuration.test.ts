import { describe, it, expect, vi } from "vitest";
import { REQUEST_BUDGET_MS } from "@/services/httpTimeout";

// Route modules pull in DB/auth services at import time; only exports matter here.
vi.mock("@/services/db", () => ({ getPool: vi.fn(), query: vi.fn() }));

describe("emission routes maxDuration", () => {
  it.each([
    ["invoices", () => import("./invoices/route")],
    ["credit-notes", () => import("./credit-notes/route")],
    ["partial-credit-notes", () => import("./partial-credit-notes/route")],
  ])("%s pins maxDuration = 300 and the budget fits inside it", async (_name, load) => {
    const mod = await load();
    expect(mod.maxDuration).toBe(300);
    expect(REQUEST_BUDGET_MS).toBeLessThan(mod.maxDuration * 1000);
  });
});
