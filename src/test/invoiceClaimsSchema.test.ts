import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { InvoiceClaimStatus } from "@/services/invoiceClaims";

/**
 * `docs/sql/SQL_T6_reconciliacion.sql` is run by hand in Supabase and is invisible to
 * tsc, vitest and `next build`; the claim tests use a mocked database. That is how
 * production ended up with a `CHECK` that rejects `annulling` and every full
 * annulment failing (§8.1-B of docs/AUDIT_REPORT.md) with every gate green. This
 * asserts SHAPE only; the proof that the script applies is Jean's V1–V4 (task 6.2).
 */
const sql = readFileSync(
  path.resolve(process.cwd(), "docs/sql/SQL_T6_reconciliacion.sql"),
  "utf8",
).replace(/\r\n/g, "\n");
const noComments = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");

/**
 * Every value of `InvoiceClaimStatus`. `Record<…>` makes tsc (gate 1) fail when a
 * status is added to the type and not here, or listed here and not in the type.
 */
const STATUSES: Record<InvoiceClaimStatus, true> = {
  pending: true,
  emitted: true,
  unknown: true,
  annulling: true,
  annulled: true,
};
const ALL_STATUSES = Object.keys(STATUSES).sort();

function quotedList(list: string): string[] {
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort();
}

const [part1 = "", part2 = ""] = noComments.split(/^BEGIN;\s*$/m).slice(1);
/** The statements inside each transaction, without the read-only V-queries after COMMIT. */
const tx1 = part1.split(/^COMMIT;\s*$/m)[0];
const tx2 = part2.split(/^COMMIT;\s*$/m)[0];

describe("T6 SQL — invoice_claims", () => {
  it("runs in exactly two transactions: part 1 (CHECK) and part 2 (columns)", () => {
    expect(noComments.match(/^BEGIN;\s*$/gm)).toHaveLength(2);
    expect(noComments.match(/^COMMIT;\s*$/gm)).toHaveLength(2);
    expect(part1).toContain("invoice_claims_status_check");
    expect(part2).toContain("attempt_started_at");
  });

  it("allows every InvoiceClaimStatus in the status CHECK, and nothing else", () => {
    const check = tx1.match(
      /ADD CONSTRAINT invoice_claims_status_check\s+CHECK \(status IN \(([^)]*)\)\)/,
    );
    expect(check).not.toBeNull();
    expect(quotedList(check![1])).toEqual(ALL_STATUSES);
  });

  it("part 1 stands alone: replaces the CHECK and touches no T6 column", () => {
    expect(tx1).toMatch(/DROP CONSTRAINT IF EXISTS invoice_claims_status_check/);
    expect(tx1).not.toMatch(/attempt_started_at|reconcile_/);
    // Its V1 sits between its COMMIT and part 2.
    expect(part1).toMatch(/pg_get_constraintdef/);
  });

  it("adds the four reconciliation columns, idempotently", () => {
    for (const col of [
      "attempt_started_at",
      "reconcile_checked_at",
      "reconcile_absent_count",
      "reconcile_first_absent_at",
    ]) {
      expect(tx2).toMatch(new RegExp(`ADD COLUMN IF NOT EXISTS ${col}\\s+`));
    }
    expect(tx2).toMatch(/reconcile_absent_count\s+smallint NOT NULL DEFAULT 0/);
  });

  it("backfills attempt_started_at from claimed_at only where it is NULL", () => {
    // A default of now() on ADD COLUMN would stamp old rows with the script's time,
    // and an unguarded backfill would overwrite live attempts on a second run.
    expect(tx2).toMatch(/ADD COLUMN IF NOT EXISTS attempt_started_at\s+timestamptz,/);
    expect(tx2).toMatch(
      /SET attempt_started_at = claimed_at\s+WHERE attempt_started_at IS NULL;/,
    );
    const backfill = tx2.indexOf("SET attempt_started_at = claimed_at");
    expect(backfill).toBeGreaterThan(-1);
    expect(tx2.indexOf("SET NOT NULL")).toBeGreaterThan(backfill);
    expect(tx2).toMatch(/ALTER COLUMN attempt_started_at SET DEFAULT now\(\)/);
  });

  it("indexes only the non-terminal statuses, idempotently", () => {
    const idx = tx2.match(
      /CREATE INDEX IF NOT EXISTS invoice_claims_reconcile_idx\s+ON public\.invoice_claims \(attempt_started_at\)\s+WHERE status IN \(([^)]*)\);/,
    );
    expect(idx).not.toBeNull();
    const statuses = quotedList(idx![1]);
    expect(statuses).toEqual(["annulling", "pending", "unknown"]);
    for (const s of statuses) expect(ALL_STATUSES).toContain(s);
  });

  it("aborts part 2 before the backfill if an annulling claim has no known start", () => {
    // Its only timestamp, claimed_at, is the EMISSION time: backfilling it would
    // anchor the credit-note search to the wrong dates (§H 6.1).
    const guard = tx2.match(/DO \$\$([\s\S]*?)\$\$;/);
    expect(guard).not.toBeNull();
    expect(guard![1]).toMatch(/status = 'annulling' AND attempt_started_at IS NULL/);
    expect(guard![1]).toMatch(/RAISE EXCEPTION/);
    expect(tx2.indexOf("DO $$")).toBeLessThan(tx2.indexOf("SET attempt_started_at = claimed_at"));
    expect(tx2.indexOf("DO $$")).toBeGreaterThan(tx2.indexOf("ADD COLUMN IF NOT EXISTS attempt_started_at"));
  });

  it("never deletes data or touches another table", () => {
    const statements = `${tx1}\n${tx2}`;
    expect(statements).not.toMatch(/\b(DROP TABLE|DROP COLUMN|DROP INDEX|TRUNCATE|DELETE)\b/i);
    const tables = [
      ...statements.matchAll(/\b(?:ALTER TABLE|UPDATE|ON|FROM|INTO)\s+(?:public\.)?(\w+)/gi),
    ].map((m) => m[1]);
    expect(tables.length).toBeGreaterThan(0);
    expect(new Set(tables)).toEqual(new Set(["invoice_claims"]));
  });

  it("bounds the wait for the table lock inside both transactions, before any ALTER", () => {
    for (const tx of [tx1, tx2]) {
      const timeout = tx.indexOf("SET LOCAL lock_timeout = '5s';");
      expect(timeout).toBeGreaterThan(-1);
      expect(timeout).toBeLessThan(tx.indexOf("ALTER TABLE"));
    }
  });
});
