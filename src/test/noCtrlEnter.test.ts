import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { SRC } from "@/test/importGraph";

/** E.10: no Ctrl/Cmd+Enter shortcut anywhere in the app; the button (Tab + Enter) is the only way to submit. */
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(resolve(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [resolve(dir, e.name)] : []);

describe("no Ctrl/Cmd+Enter shortcut in src/", () => {
  const files = walk(SRC);
  it("no keydown handler combines ctrlKey/metaKey with Enter", () => {
    const hits = files.filter((f) => /\b(ctrlKey|metaKey)\b/.test(readFileSync(f, "utf8")) && /["']Enter["']/.test(readFileSync(f, "utf8"))).map((f) => relative(SRC, f));
    expect(hits).toEqual([]);
  });
  it("no user-facing mention of the shortcut or «facturas reales» in the mode label", () => {
    const hits = files.filter((f) => /Ctrl\s*\+\s*Enter|Ctrl\/Cmd|Producción · facturas reales/.test(readFileSync(f, "utf8"))).map((f) => relative(SRC, f));
    expect(hits).toEqual([]);
  });
});
