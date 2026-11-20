import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { documentKeySchema } from "@/mappers/documentKey";

/**
 * Plan V · V3.1 — `docs/sql/SQL_V_descartes.sql` is run by hand in Supabase and
 * is invisible to tsc, vitest and `next build`. This pins its SHAPE; the proof
 * that it applies is `queueDismissalsDdl.pg.test.ts` and Jean's V1–V3.
 */
const sql = readFileSync(path.resolve(process.cwd(), "docs/sql/SQL_V_descartes.sql"), "utf8").replace(/\r\n/g, "\n");
const noComments = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");
const [, afterBegin = ""] = noComments.split(/^BEGIN;\s*$/m);
const [tx = "", verification = ""] = afterBegin.split(/^COMMIT;\s*$/m);
const tableBody = tx.match(/CREATE TABLE IF NOT EXISTS public\.queue_dismissals \(([\s\S]*?)\n\);/)?.[1] ?? "";

describe("SQL_V_descartes.sql (V3.1)", () => {
  it("is one transaction with a lock timeout, and only additive statements", () => {
    expect(tableBody).not.toBe("");
    expect(tx).toMatch(/SET LOCAL lock_timeout = '5s';/);
    expect(tx).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE|INSERT)\b/i);
    expect(tx).not.toMatch(/ALTER TABLE public\.(?!queue_dismissals\b)/);
  });

  it("has the five columns of the plan, document_key as the primary key", () => {
    const columns = [...tableBody.matchAll(/^\s{2}([a-z_]+)\s+(text|uuid|timestamptz)\b/gm)].map((m) => m[1]);
    expect(columns).toEqual(["document_key", "dismissed_by", "dismissed_at", "restored_at", "restored_by"]);
    expect(tableBody).toMatch(/document_key\s+text\s+PRIMARY KEY/);
    expect(tableBody).toMatch(/dismissed_by\s+uuid\s+NOT NULL REFERENCES public\.staff_users \(id\)/);
    expect(tableBody).toMatch(/dismissed_at\s+timestamptz\s+NOT NULL DEFAULT now\(\)/);
  });

  it("never lets a deleted staff user erase who dismissed or restored (no ON DELETE)", () => {
    expect(tableBody).not.toMatch(/ON DELETE/i);
  });

  it("checks the same key shape as documentKeySchema: only an emittable invoice number", () => {
    const pattern = tableBody.match(/CHECK \(document_key ~ '([^']+)'\)/)?.[1];
    expect(pattern).toBeDefined();
    const re = new RegExp(pattern!);
    for (const key of ["11260000123", "00000000001", "1126000012", "112600001234", "borrador-9", "consulta-9", "12345", "1126000012a", " 11260000123"]) {
      expect(re.test(key), key).toBe(documentKeySchema.safeParse(key).success);
    }
  });

  it("enables RLS without policies and revokes anon/authenticated", () => {
    expect(tx).toMatch(/ALTER TABLE public\.queue_dismissals ENABLE ROW LEVEL SECURITY;/);
    expect(tx).toMatch(/REVOKE ALL ON TABLE public\.queue_dismissals FROM anon, authenticated;/);
    expect(tx).not.toMatch(/CREATE POLICY/i);
  });

  it("ships read-only verification queries after COMMIT", () => {
    expect(verification).toMatch(/information_schema\.columns/);
    expect(verification).toMatch(/pg_constraint/);
    expect(verification).toMatch(/relrowsecurity/);
    // String literals stripped: has_table_privilege('anon', …, 'SELECT, INSERT, UPDATE, DELETE') names privileges, it writes nothing.
    expect(verification.replace(/'[^']*'/g, "''")).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE|INSERT|ALTER|CREATE)\b/i);
  });
});
