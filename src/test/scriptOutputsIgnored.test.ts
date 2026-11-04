import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Audit 2026-11-04 — `.claude/CLAUDE.md §Secrets`: script output measured
 * against production can carry real clinic data and stays out of git. Every
 * file a script's own usage line redirects to (`> x.txt`, `| Out-File … x.txt`)
 * must be ignored. `prueba-t9.txt` and `catalogos-t10.txt` were not.
 */
const ROOT = resolve(__dirname, "../..");
const SCRIPTS = resolve(ROOT, "scripts");
const REDIRECT = /(?:>\s*|Out-File\s+(?:-Encoding\s+\S+\s+)?)([A-Za-z0-9_.-]+\.txt)\b/g;

function scriptFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? scriptFiles(join(dir, e.name)) : /\.(ts|cjs|sh)$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

const targets = [...new Set(scriptFiles(SCRIPTS).flatMap((f) => [...readFileSync(f, "utf8").matchAll(REDIRECT)].map((m) => m[1])))];

function ignored(file: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "--no-index", "-q", file], { cwd: ROOT, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe("script outputs never reach git", () => {
  it("finds the documented redirect targets", () => {
    expect(targets).toEqual(expect.arrayContaining(["medicion-t11.txt", "prueba-t9.txt", "catalogos-t10.txt"]));
  });

  it("every documented output file of scripts/ is ignored at the repo root", () => {
    expect(targets.filter((t) => !ignored(t))).toEqual([]);
  });
});
