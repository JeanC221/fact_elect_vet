import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

/**
 * Shared import-graph walker for "route X never reaches module Y" tests (task
 * 2.15's queue cache, task 5.6's soft lock). Like `sessionRequest.ts`, it
 * imports nothing from `vitest` and is not collected as a test.
 */

/** `src/`, the root `@/` resolves to. */
export const SRC = resolve(__dirname, "..");

/** Every `route.ts` under `app/api`, relative to `SRC`. */
export function allApiRoutes(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(resolve(dir, e.name)) : e.name === "route.ts" ? [resolve(dir, e.name)] : []);
  return walk(resolve(SRC, "app/api")).map((f) => relative(SRC, f));
}

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? resolve(SRC, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  if (!base) return null; // package import
  const candidates = [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts")];
  return candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

/**
 * Absolute paths of every source file `entry` reaches through static or dynamic
 * imports. Files in `skip` are neither entered nor reported: «reaches Y other
 * than through X».
 */
export function reachableFrom(entry: string, skip: readonly string[] = []): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file) || skip.includes(file)) continue;
    seen.add(file);
    const code = readFileSync(file, "utf8");
    for (const m of code.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) {
      const next = resolveImport(file, m[1]);
      if (next) stack.push(next);
    }
  }
  return seen;
}
