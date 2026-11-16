import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * P4/A2 «Recibo hecho» — `docs/sql/SQL_P4_recibo_abono.sql` runs by hand in
 * Supabase. Shape only; the `.pg` suites apply the real script through
 * `createEmissionSchema` (`src/test/pgRouteHarness.ts`).
 */
const code = readFileSync(path.resolve(process.cwd(), "docs/sql/SQL_P4_recibo_abono.sql"), "utf8")
  .replace(/\r\n/g, "\n")
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");
const [, afterBegin = ""] = code.split(/^BEGIN;\s*$/m);
const [body = ""] = afterBegin.split(/^COMMIT;\s*$/m);

describe("SQL_P4_recibo_abono.sql — shape", () => {
  it("is one transaction with a lock timeout", () => {
    expect(code.match(/^BEGIN;\s*$/gm)).toHaveLength(1);
    expect(code.match(/^COMMIT;\s*$/gm)).toHaveLength(1);
    expect(body).toMatch(/SET LOCAL lock_timeout/);
  });

  it("only adds nullable columns: no DROP, DELETE, UPDATE or TRUNCATE", () => {
    expect(body).not.toMatch(/DROP\s|DELETE\s+FROM|UPDATE\s|TRUNCATE/i);
    expect(body).toMatch(/ADD COLUMN IF NOT EXISTS receipt_confirmed_at timestamptz NULL/);
    expect(body).toMatch(/ADD COLUMN IF NOT EXISTS receipt_confirmed_by uuid NULL REFERENCES public\.staff_users \(id\)/);
  });
});
