import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { SRC } from "@/test/importGraph";

/**
 * Audit 2026-11-04 — `docs/proyecto/UI_UX_DESIGN_SPEC.md §4.1` and
 * `.claude/CLAUDE.md §UI`: border radius ≤ `rounded-md`, never `rounded-2xl`/`3xl`.
 * `rounded-full` stays allowed: it draws dots, pills and spinners, not cards.
 * Static, like `vercelSecurityHeaders.test.ts`: no render needed to catch a class.
 */
const FORBIDDEN = /\brounded(?:-[trblse]{1,2})?-(lg|xl|2xl|3xl)\b/g;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "mocks" ? [] : tsxFiles(path);
    return e.name.endsWith(".tsx") && !e.name.includes(".test.") ? [path] : [];
  });
}

describe("UI spec — border radius", () => {
  it("no component, page or layout uses a radius above rounded-md", () => {
    const offenders = tsxFiles(SRC).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(FORBIDDEN)].map((m) => `${relative(SRC, file)}: ${m[0]}`),
    );
    expect(offenders).toEqual([]);
  });
});
