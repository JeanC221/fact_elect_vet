import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { freezeDeep } from "./queueReadCache";

/**
 * Task 2.15 — emission routes re-read Provet on every request (C-18/C-19):
 * none may reach the queue cache, directly or through another module. Checked
 * the other way round so a new route is covered too: ONLY the queue route may.
 */
const SRC = resolve(__dirname, "..");
const QUEUE_ROUTE = "app/api/consultations/route.ts";
const EMISSION_ROUTES = [
  "app/api/invoices/route.ts",
  "app/api/credit-notes/route.ts",
  "app/api/partial-credit-notes/route.ts",
  "app/api/annulment-detector/route.ts",
];
const allRoutes = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? allRoutes(resolve(dir, e.name)) : e.name === "route.ts" ? [resolve(dir, e.name)] : []);
const OTHER_ROUTES = allRoutes(resolve(SRC, "app/api"))
  .map((f) => relative(SRC, f))
  .filter((r) => r !== QUEUE_ROUTE);
const CACHE_MODULES = ["services/queueReadCache.ts", "services/ttlFlight.ts"].map((p) => resolve(SRC, p));

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? resolve(SRC, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null; // package import
  const candidates = [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts")];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

function reachableFrom(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const next = resolveImport(file, m[1]);
      if (next) stack.push(next);
    }
  }
  return seen;
}

describe("queueReadCache — only the queue route uses it (2.15)", () => {
  it("every emission route is among the routes checked", () => {
    expect(OTHER_ROUTES).toEqual(expect.arrayContaining(EMISSION_ROUTES));
  });

  it.each(OTHER_ROUTES)("%s does not import the queue cache, even transitively", (route) => {
    const reached = reachableFrom(resolve(SRC, route));
    expect(reached.size).toBeGreaterThan(1); // the walker really followed imports
    for (const mod of CACHE_MODULES) expect(reached.has(mod)).toBe(false);
  });

  it("the queue route does import it (the walker can see it)", () => {
    expect(reachableFrom(resolve(SRC, QUEUE_ROUTE)).has(CACHE_MODULES[0])).toBe(true);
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
