import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const readme = read("README.md");

function walk(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir)).flatMap((name) => {
    const rel = `${dir}/${name}`;
    if (statSync(path.join(ROOT, rel)).isDirectory()) return walk(rel);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [rel] : [];
  });
}
const codeFiles = [...walk("src"), ...walk("scripts")].filter((f) => !f.startsWith("src/test/"));
const code = new Map(codeFiles.map((f) => [f, read(f)]));

/** Variables the code reads that the README deliberately does not list. */
const NOT_IN_README = new Set([
  "NODE_ENV", // fixed by Next.js
  "VITEST", // test runner flag
  "SIIGO_SANDBOX_MODE", // guard of the sandbox-only scripts (probar-*), not app config
  "VERIFY_PG_URL", // scripts/verificar-lock-nc.ts only
  "VERIFY_ITERATIONS", // scripts/verificar-lock-nc.ts only
]);
/** Documented in the README but absent from `.env.example` on purpose. */
const NOT_IN_EXAMPLE = new Set(["SIIGO_BASE_URL"]); // legacy alias, see siigoConfig.ts

const varsTable = readme.split("### Environment variables")[1]?.split("\n### ")[0] ?? "";
const readmeVars = new Set([...varsTable.matchAll(/^\| `([A-Z][A-Z0-9_]+)` \|/gm)].map((m) => m[1]));

const codeVars = new Set<string>();
for (const text of code.values()) {
  for (const m of text.matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)) codeVars.add(m[1]);
  for (const m of text.matchAll(/requireEnv\(\s*["']([A-Z][A-Z0-9_]+)["']/g)) codeVars.add(m[1]);
}

describe("README ↔ code: environment variables", () => {
  it("finds the table and the code scan is not empty", () => {
    expect(readmeVars.size).toBeGreaterThan(10);
    expect(codeVars.has("JWT_SECRET")).toBe(true);
  });

  it("every variable in the README has a reader in src/ or scripts/", () => {
    const orphans = [...readmeVars].filter((v) => !codeVars.has(v));
    expect(orphans).toEqual([]);
  });

  it("every variable the code reads is in the README (or in the explicit exclusions)", () => {
    const missing = [...codeVars].filter((v) => !readmeVars.has(v) && !NOT_IN_README.has(v));
    expect(missing).toEqual([]);
  });

  it("README and .env.example list the same variables", () => {
    const example = new Set([...read(".env.example").matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
    expect([...example].filter((v) => !readmeVars.has(v))).toEqual([]);
    expect([...readmeVars].filter((v) => !example.has(v) && !NOT_IN_EXAMPLE.has(v))).toEqual([]);
  });
});

describe("README ↔ repo: commands and files", () => {
  const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };

  it("every `npm run X` exists in package.json", () => {
    const used = [...readme.matchAll(/npm run ([\w:-]+)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((s) => !(s in pkg.scripts))).toEqual([]);
  });

  it("every `npx tsx scripts/X` exists", () => {
    const used = [...readme.matchAll(/npx tsx (scripts\/[\w.-]+)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((f) => !existsSync(path.join(ROOT, f)))).toEqual([]);
  });

  it("every file or folder cited in backticks exists", () => {
    const cited = [...readme.matchAll(/`((?:src|scripts|docs|\.github)\/[^`\s*]*|[\w.-]+\.(?:md|json|yml|ts|js|example))`/g)]
      .map((m) => m[1])
      .filter((p) => !p.includes("{") && !p.startsWith("."));
    // Bare names ("auth.ts", "backup.yml") are shorthand inside the "Read by" and workflow tables:
    // they must match some file of src/, scripts/ or .github/workflows/.
    const known = new Set(
      [...codeFiles, ...readdirSync(path.join(ROOT, ".github/workflows")).map((n) => `.github/workflows/${n}`)].map((f) =>
        path.basename(f),
      ),
    );
    const missing = cited.filter((p) => !existsSync(path.join(ROOT, p)) && !(!p.includes("/") && known.has(p)));
    expect(missing).toEqual([]);
  });
});
