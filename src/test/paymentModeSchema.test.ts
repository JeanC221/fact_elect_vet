import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { catalogMappingSchema } from "@/mappers/catalogMapping";

/**
 * P4/A2 T2 — `docs/sql/SQL_P4_modo_pago.sql` runs by hand in Supabase and is
 * invisible to tsc and `next build`. This asserts SHAPE only and ties the CHECK
 * lists to the Zod enum; the `.pg` suites apply the real script through
 * `createEmissionSchema` (`src/test/pgRouteHarness.ts`).
 */
const sql = readFileSync(path.resolve(process.cwd(), "docs/sql/SQL_P4_modo_pago.sql"), "utf8").replace(/\r\n/g, "\n");
const code = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");
const [, afterBegin = ""] = code.split(/^BEGIN;\s*$/m);
const [body = ""] = afterBegin.split(/^COMMIT;\s*$/m);

const ZOD_MODES = [...catalogMappingSchema.shape.invoicePaymentMode.unwrap().options].sort();

function quotedList(list: string): string[] {
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort();
}

describe("SQL_P4_modo_pago.sql — shape", () => {
  it("is one transaction with a lock timeout", () => {
    expect(code.match(/^BEGIN;\s*$/gm)).toHaveLength(1);
    expect(code.match(/^COMMIT;\s*$/gm)).toHaveLength(1);
    expect(body).toMatch(/SET LOCAL lock_timeout/);
  });

  it("only adds: no DROP COLUMN, DROP TABLE, DELETE or TRUNCATE", () => {
    expect(body).not.toMatch(/DROP\s+(COLUMN|TABLE)|DELETE\s+FROM|TRUNCATE/i);
  });

  it("catalog_mapping.invoice_payment_mode: NOT NULL DEFAULT 'contado', CHECK equal to the Zod enum", () => {
    expect(body).toMatch(/ADD COLUMN IF NOT EXISTS invoice_payment_mode text NOT NULL DEFAULT 'contado'/);
    const check = body.match(/CHECK \(invoice_payment_mode IN \(([^)]*)\)\)/);
    expect(check).not.toBeNull();
    expect(quotedList(check![1])).toEqual(ZOD_MODES);
  });

  it("catalog_mapping.credit_payment_type_id: NULL integer, positive when set", () => {
    expect(body).toMatch(/ADD COLUMN IF NOT EXISTS credit_payment_type_id integer NULL/);
    expect(body).toMatch(/CHECK \(credit_payment_type_id IS NULL OR credit_payment_type_id > 0\)/);
  });

  it("invoices.payment_mode: nullable, NO default (NULL = unknown, §4), CHECK equal to the Zod enum", () => {
    const add = body.match(/ALTER TABLE public\.invoices\s+ADD COLUMN IF NOT EXISTS payment_mode ([^;]*);/);
    expect(add).not.toBeNull();
    expect(add![1].trim()).toBe("text NULL");
    expect(add![1]).not.toMatch(/DEFAULT/i);
    const check = body.match(/CHECK \(payment_mode IS NULL OR payment_mode IN \(([^)]*)\)\)/);
    expect(check).not.toBeNull();
    expect(quotedList(check![1])).toEqual(ZOD_MODES);
  });

  it("every constraint is dropped before it is added (idempotent re-run)", () => {
    const added = [...body.matchAll(/ADD CONSTRAINT (\w+)/g)].map((m) => m[1]);
    expect(added.sort()).toEqual([
      "catalog_mapping_credit_payment_type_id_check",
      "catalog_mapping_invoice_payment_mode_check",
      "invoices_payment_mode_check",
    ]);
    for (const name of added) expect(body).toContain(`DROP CONSTRAINT IF EXISTS ${name}`);
  });

  it("the backfill writes only 'contado', only on NULL invoices of kind 'invoice', before a fixed instant", () => {
    const updates = [...body.matchAll(/UPDATE public\.(\w+)\s+SET ([^;]*);/g)];
    expect(updates).toHaveLength(1);
    const [, table, rest] = updates[0];
    expect(table).toBe("invoices");
    expect(rest).toMatch(/^payment_mode = 'contado'\s+WHERE payment_mode IS NULL/);
    expect(rest).toMatch(/AND document_kind = 'invoice'/);
    expect(rest).toMatch(/AND created_at < timestamptz '\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}[+-]\d{2}'/);
    expect(rest).not.toMatch(/now\(\)|current_timestamp/i);
  });

  it("ends with the read-only count of invoices still without a mode, by kind", () => {
    expect(body).toMatch(/SELECT document_kind, count\(\*\) AS sin_modo\s+FROM public\.invoices\s+WHERE payment_mode IS NULL/);
  });
});
