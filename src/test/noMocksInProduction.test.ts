import { describe, expect, it } from "vitest";
import { relative, resolve } from "node:path";
import { SRC, reachableFrom } from "@/test/importGraph";

/**
 * T13 / 13.1: nothing under `src/mocks` may be reachable from a production
 * entry point. The exceptions are known leftovers that 13.2 and 13.3 empty.
 */
const ENTRIES = [
  "app/page.tsx",
  "app/layout.tsx",
  "app/settings/mapping/page.tsx",
  "hooks/useConsultationQueue.ts",
];

const KNOWN_EXCEPTIONS = new Set(["app/page.tsx", "app/settings/mapping/page.tsx"]);

const MOCKS_DIR = resolve(SRC, "mocks");

describe("no mocks in the production bundle", () => {
  for (const entry of ENTRIES) {
    const run = KNOWN_EXCEPTIONS.has(entry) ? it.skip : it;
    run(`${entry} does not reach src/mocks`, () => {
      const reached = [...reachableFrom(resolve(SRC, entry))]
        .filter((f) => f.startsWith(MOCKS_DIR))
        .map((f) => relative(SRC, f));
      expect(reached).toEqual([]);
    });
  }

  it("lists exceptions that still exist (13.2 and 13.3 empty this list)", () => {
    const stale = [...KNOWN_EXCEPTIONS].filter(
      (entry) => ![...reachableFrom(resolve(SRC, entry))].some((f) => f.startsWith(MOCKS_DIR)),
    );
    expect(stale).toEqual([]);
  });
});
