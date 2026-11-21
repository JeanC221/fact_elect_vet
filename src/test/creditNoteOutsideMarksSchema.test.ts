import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** `docs/sql/SQL_NC_hechas_en_siigo.sql` se corre a mano en Supabase y no lo ven tsc, vitest ni `next build`: se fija su FORMA. */
const sql = readFileSync(path.resolve(process.cwd(), "docs/sql/SQL_NC_hechas_en_siigo.sql"), "utf8").replace(/\r\n/g, "\n");
const noComments = sql.split("\n").map((l) => l.replace(/--.*$/, "")).join("\n");
const [, afterBegin = ""] = noComments.split(/^BEGIN;\s*$/m);
const [tx = ""] = afterBegin.split(/^COMMIT;\s*$/m);
const tableBody = tx.match(/CREATE TABLE IF NOT EXISTS public\.credit_note_outside_marks \(([\s\S]*?)\n\);/)?.[1] ?? "";

describe("SQL_NC_hechas_en_siigo.sql", () => {
  it("es una transacción con lock_timeout y solo sentencias aditivas", () => {
    expect(tableBody).not.toBe("");
    expect(tx).toMatch(/SET LOCAL lock_timeout = '5s';/);
    expect(tx).not.toMatch(/\b(DROP|DELETE|TRUNCATE|UPDATE|INSERT)\b/i);
    expect(tx).not.toMatch(/ALTER TABLE public\.(?!credit_note_outside_marks\b)/);
  });
  it("cuatro columnas, el id de Provet como llave y solo dígitos sin cero inicial", () => {
    const columns = [...tableBody.matchAll(/^\s{2}([a-z_]+)\s+(text|uuid|timestamptz)\b/gm)].map((m) => m[1]);
    expect(columns).toEqual(["provet_credit_note_id", "marked_by", "marked_at", "siigo_number"]);
    expect(tableBody).toMatch(/provet_credit_note_id\s+text\s+PRIMARY KEY CHECK \(provet_credit_note_id ~ '\^\[1-9\]\[0-9\]\*\$'\)/);
    expect(tableBody).toMatch(/marked_by\s+uuid\s+NOT NULL REFERENCES public\.staff_users \(id\)(?! ON DELETE)/);
  });
  it("RLS sin políticas y sin acceso a anon/authenticated", () => {
    expect(tx).toMatch(/ALTER TABLE public\.credit_note_outside_marks ENABLE ROW LEVEL SECURITY;/);
    expect(tx).toMatch(/REVOKE ALL ON TABLE public\.credit_note_outside_marks FROM anon, authenticated;/);
    expect(tx).not.toMatch(/CREATE POLICY/i);
  });
});
