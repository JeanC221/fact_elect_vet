import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { SRC, reachableFrom } from "@/test/importGraph";

/**
 * T13 / 13.1: nothing under `src/mocks` may be reachable from a production
 * entry point. 13.3 emptied the list of known exceptions.
 *
 * Audit 2026-11-04 — the entries were four hand-picked files, so a route
 * handler, a settings page or `proxy.ts` importing a mock went unnoticed. They
 * are now every Next entry file under `src/app` plus the proxy, found on disk.
 */
const ENTRY_FILE = /^(page|layout|route|error|global-error|not-found)\.tsx?$/;

function appEntries(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return appEntries(path);
    return ENTRY_FILE.test(e.name) ? [relative(SRC, path)] : [];
  });
}

const ENTRIES = [
  ...appEntries(resolve(SRC, "app")),
  "proxy.ts",
  // Not an entry, but the queue's client hook: kept from the original list.
  "hooks/useConsultationQueue.ts",
];

const KNOWN_EXCEPTIONS = new Set<string>();

const MOCKS_DIR = resolve(SRC, "mocks");

describe("no mocks in the production bundle", () => {
  it("covers every page, layout and route handler (not a hand-picked list)", () => {
    expect(ENTRIES).toContain("app/page.tsx");
    expect(ENTRIES).toContain("app/api/invoices/route.ts");
    // 26 route handlers on 2026-11-04 (`find src/app -name route.ts`).
    expect(ENTRIES.filter((e) => e.endsWith("route.ts")).length).toBeGreaterThanOrEqual(26);
  });

  for (const entry of ENTRIES) {
    const run = KNOWN_EXCEPTIONS.has(entry) ? it.skip : it;
    run(`${entry} does not reach src/mocks`, () => {
      const reached = [...reachableFrom(resolve(SRC, entry))]
        .filter((f) => f.startsWith(MOCKS_DIR))
        .map((f) => relative(SRC, f));
      expect(reached).toEqual([]);
    });
  }

  it("lists exceptions that still exist (13.3 empties this list)", () => {
    const stale = [...KNOWN_EXCEPTIONS].filter(
      (entry) => ![...reachableFrom(resolve(SRC, entry))].some((f) => f.startsWith(MOCKS_DIR)),
    );
    expect(stale).toEqual([]);
  });
});
