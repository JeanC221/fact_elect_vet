import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEVICE_ID_PATTERN, generateDeviceId } from "@/mappers/deviceId";
import type { CredentialRole } from "@/services/auth";

/**
 * `docs/sql/SQL_T5_cola.sql` is run by hand in Supabase and is invisible to tsc,
 * vitest and `next build` (the same blind spot as §8.1-B of docs/AUDIT_REPORT.md).
 * This asserts SHAPE only; the proof that the script applies is Jean's V1–V4
 * (task 5.2).
 */
const sql = readFileSync(
  path.resolve(process.cwd(), "docs/sql/SQL_T5_cola.sql"),
  "utf8",
).replace(/\r\n/g, "\n");
const noComments = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");

/**
 * Every value of `CredentialRole`. `Record<…>` makes tsc (gate 1) fail when a
 * role is added to the type and not here, or listed here and not in the type.
 */
const ROLES: Record<CredentialRole, true> = { admin: true, employee: true, mapper: true };
// `mapper` nunca toma un bloqueo de edición (no ve la cola): este CHECK queda con admin y employee.
const ALL_ROLES = Object.keys(ROLES).filter((r) => r !== "mapper").sort();

function quotedList(list: string): string[] {
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort();
}

const [, afterBegin = ""] = noComments.split(/^BEGIN;\s*$/m);
/** The statements inside the transaction; the read-only V-queries come after COMMIT. */
const [tx = "", verification = ""] = afterBegin.split(/^COMMIT;\s*$/m);
const table = tx.match(
  /CREATE TABLE IF NOT EXISTS public\.consultation_edit_locks \(([\s\S]*?)\n\);/,
);
const tableBody = table?.[1] ?? "";

describe("T5 SQL — consultation_edit_locks and invoices index", () => {
  it("runs in exactly one transaction with the V-queries after it", () => {
    expect(noComments.match(/^BEGIN;\s*$/gm)).toHaveLength(1);
    expect(noComments.match(/^COMMIT;\s*$/gm)).toHaveLength(1);
    expect(table).not.toBeNull();
    for (const v of ["consultation_edit_locks", "pg_indexes", "invoice_claims"]) {
      expect(verification).toContain(v);
    }
  });

  it("bounds the wait for the lock inside the transaction, before any DDL", () => {
    const timeout = tx.indexOf("SET LOCAL lock_timeout = '5s';");
    expect(timeout).toBeGreaterThan(-1);
    expect(timeout).toBeLessThan(tx.indexOf("CREATE TABLE"));
    expect(timeout).toBeLessThan(tx.indexOf("CREATE INDEX"));
  });

  it("creates the table with the five columns of §9.2-A, idempotently", () => {
    const columns = [...tableBody.matchAll(/^\s+(\w+)\s+(text|timestamptz)\b/gm)].map((m) => m[1]);
    expect(columns).toEqual([
      "consultation_id",
      "editing_by",
      "editing_role",
      "editing_since",
      "editing_until",
    ]);
    expect(tableBody).toMatch(/consultation_id\s+text\s+PRIMARY KEY/);
    expect(tableBody).toMatch(/editing_since\s+timestamptz\s+NOT NULL DEFAULT now\(\)/);
    expect(tableBody).toMatch(/editing_until\s+timestamptz\s+NOT NULL,/);
    expect(tableBody).toMatch(/CHECK \(editing_until > editing_since\)/);
  });

  it("allows every CredentialRole in the editing_role CHECK, and nothing else", () => {
    const check = tableBody.match(
      /editing_role\s+text\s+NOT NULL CHECK \(editing_role IN \(([^)]*)\)\)/,
    );
    expect(check).not.toBeNull();
    expect(quotedList(check![1])).toEqual(ALL_ROLES);
  });

  it("constrains editing_by with the exact X-Device-Id pattern", () => {
    const check = tableBody.match(/editing_by\s+text\s+NOT NULL CHECK \(editing_by ~ '([^']*)'\)/);
    expect(check).not.toBeNull();
    expect(check![1]).toBe(DEVICE_ID_PATTERN.source);
    expect(DEVICE_ID_PATTERN.flags).toBe("");
  });

  it("mints device ids the CHECK accepts", () => {
    const ids = new Set(Array.from({ length: 50 }, generateDeviceId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(DEVICE_ID_PATTERN);
  });

  it("indexes invoices by consultation_id, idempotently", () => {
    expect(tx).toMatch(
      /CREATE INDEX IF NOT EXISTS invoices_consultation_id_idx\s+ON public\.invoices \(consultation_id\);/,
    );
  });

  it("creates only its two objects, idempotently, and never touches invoice_claims", () => {
    // The claim stays the only real lock by construction (§9.2-A): invoice_claims
    // may only appear in the read-only V-queries after COMMIT.
    expect(tx).not.toMatch(/invoice_claims/);
    expect(tableBody).not.toMatch(/REFERENCES/i);
    expect(tx).not.toMatch(/\b(DROP|TRUNCATE|DELETE|UPDATE|INSERT|GRANT)\b/i);
    const creates = [...tx.matchAll(/\bCREATE\s+(.*)/gi)].map((m) => m[1].trim());
    expect(creates).toEqual([
      "TABLE IF NOT EXISTS public.consultation_edit_locks (",
      "INDEX IF NOT EXISTS invoices_consultation_id_idx",
    ]);
  });

  it("locks the new table down like every other public table (RLS, no grants)", () => {
    // Only the new table may be altered, and only to enable RLS: invoices and
    // invoice_claims keep their definitions.
    const alters = [...tx.matchAll(/\bALTER\s+(.*);/gi)].map((m) => m[1].trim());
    expect(alters).toEqual(["TABLE public.consultation_edit_locks ENABLE ROW LEVEL SECURITY"]);
    const revokes = [...tx.matchAll(/\bREVOKE\s+(.*);/gi)].map((m) => m[1].trim());
    expect(revokes).toEqual(["ALL ON TABLE public.consultation_edit_locks FROM anon, authenticated"]);
    expect(tx).not.toMatch(/CREATE POLICY/i);
    expect(tx.indexOf("ENABLE ROW LEVEL SECURITY")).toBeGreaterThan(tx.indexOf("CREATE TABLE"));
  });

  it("keeps the verification queries read-only", () => {
    const statements = verification
      .split(";")
      .map((st) => st.trim())
      .filter(Boolean);
    expect(statements.length).toBeGreaterThanOrEqual(6);
    for (const st of statements) expect(st).toMatch(/^SELECT\b/);
    expect(verification).toMatch(/relrowsecurity/);
  });
});
