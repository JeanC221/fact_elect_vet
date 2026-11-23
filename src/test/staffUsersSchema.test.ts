import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { hashPassword } from "@/services/passwordHash";
import type { CredentialRole } from "@/services/auth";

/**
 * `docs/sql/SQL_T8_identidad.sql` is run by hand in Supabase and is invisible to
 * tsc, vitest and `next build` (the same blind spot as §8.1-B of
 * docs/AUDIT_REPORT.md). This asserts SHAPE only; the proof that the script
 * applies is Jean's V1–V7 (phase 0 of §13.2-G).
 */
const sql = readFileSync(
  path.resolve(process.cwd(), "docs/sql/SQL_T8_identidad.sql"),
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
// `mapper` se añade en docs/sql/SQL_M_rol_mapeo.sql (su test: mapperRoleSchema.test.ts); este archivo es el SQL original, ya aplicado.
const ALL_ROLES = Object.keys(ROLES).filter((r) => r !== "mapper").sort();

const [, afterBegin = ""] = noComments.split(/^BEGIN;\s*$/m);
/** The statements inside the transaction; the read-only V-queries come after COMMIT. */
const [tx = "", verification = ""] = afterBegin.split(/^COMMIT;\s*$/m);
const table = tx.match(/CREATE TABLE IF NOT EXISTS public\.staff_users \(([\s\S]*?)\n\);/);
const tableBody = table?.[1] ?? "";

/** Every `ADD COLUMN` clause in the transaction, as `{ table, column, definition }`. */
const addedColumns = [...tx.matchAll(/ALTER TABLE public\.(\w+)([\s\S]*?);/g)].flatMap(([, tbl, body]) =>
  body
    .split(/,\s*\n\s*(?=ADD COLUMN)/)
    .map((clause) => clause.match(/ADD COLUMN IF NOT EXISTS (\w+) ([\s\S]*)/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ table: tbl, column: m[1], definition: m[2].replace(/\s+/g, " ").trim() })),
);

describe("T8 SQL — staff_users and actor columns", () => {
  it("runs in exactly one transaction, lock_timeout first, with the V-queries after it", () => {
    expect(noComments.match(/^BEGIN;\s*$/gm)).toHaveLength(1);
    expect(noComments.match(/^COMMIT;\s*$/gm)).toHaveLength(1);
    expect(table).not.toBeNull();
    expect(tx.indexOf("SET LOCAL lock_timeout = '5s';")).toBeGreaterThan(-1);
    expect(tx.indexOf("SET LOCAL lock_timeout")).toBeLessThan(tx.indexOf("CREATE TABLE"));
    for (const v of ["staff_users", "pg_policies", "backup_reader", "login_rate_limits"]) {
      expect(verification).toContain(v);
    }
  });

  it("creates no users: no data statement anywhere in the script", () => {
    expect(noComments).not.toMatch(/INSERT\s+INTO|\bUPDATE\s+(public\.)?\w+\s+SET\b|\bCOPY\b/i);
  });

  it("limits role to exactly the CredentialRole values", () => {
    const check = tableBody.match(/role\s+text\s+NOT NULL CHECK \(role IN \(([^)]*)\)\)/);
    expect(check).not.toBeNull();
    expect([...(check?.[1] ?? "").matchAll(/'([^']*)'/g)].map((m) => m[1]).sort()).toEqual(ALL_ROLES);
  });

  it("accepts the hashes hashPassword() produces and nothing else", async () => {
    const pattern = tableBody.match(/password_hash ~ '([^']+)'/)?.[1];
    expect(pattern).toBeDefined();
    const re = new RegExp(pattern ?? "$^");
    expect(re.test(await hashPassword("una frase de prueba larga"))).toBe(true);
    expect(re.test("scrypt$16384$8$1$a$b")).toBe(false);
    expect(re.test("c2hhMjU2")).toBe(false);
  });

  it("enables RLS and revokes anon/authenticated before any FK points at the table", () => {
    const rls = tx.indexOf("ALTER TABLE public.staff_users ENABLE ROW LEVEL SECURITY;");
    const revoke = tx.indexOf("REVOKE ALL ON TABLE public.staff_users FROM anon, authenticated;");
    expect(rls).toBeGreaterThan(tx.indexOf("CREATE TABLE"));
    expect(revoke).toBeGreaterThan(rls);
    expect(revoke).toBeLessThan(tx.indexOf("REFERENCES"));
  });

  it("adds the six actor columns as nullable uuid (current INSERTs keep working)", () => {
    const actors = addedColumns.filter((c) => c.table !== "login_rate_limits");
    expect(actors.map((c) => `${c.table}.${c.column}`).sort()).toEqual([
      "audit_events.actor_user_id",
      "consultation_edit_locks.editing_user_id",
      "credit_note_claims.attempt_by",
      "invoice_claims.attempt_by",
      "invoices.annulled_by",
      "invoices.emitted_by",
    ]);
    for (const c of actors) {
      expect(c.definition).toMatch(/^uuid\b/);
      expect(c.definition).not.toMatch(/NOT NULL|DEFAULT/);
    }
    // audit_events is append-only: an FK with ON DELETE SET NULL would fire its UPDATE trigger.
    expect(actors.find((c) => c.table === "audit_events")?.definition).toBe("uuid");
    expect(actors.find((c) => c.column === "editing_user_id")?.definition).toMatch(/ON DELETE SET NULL$/);
    // Fiscal actors: NO ACTION, so a user who emitted, annulled or attempted a document can never be deleted.
    for (const c of actors.filter((a) => a.table !== "audit_events" && a.column !== "editing_user_id")) {
      expect(c.definition).toBe("uuid REFERENCES public.staff_users (id)");
    }
  });

  it("keeps login_rate_limits' PK so the deployed ON CONFLICT (email_hash) still resolves", () => {
    const store = readFileSync(path.resolve(process.cwd(), "src/services/loginRateLimitStore.ts"), "utf8");
    expect(store).toContain("ON CONFLICT (email_hash)");
    // The only ALTER on the table adds the two columns; nothing else (PK, UNIQUE, type, name) changes.
    const alters = [...tx.matchAll(/ALTER TABLE public\.login_rate_limits([\s\S]*?);/g)].map((m) => m[1]);
    expect(alters).toHaveLength(1);
    expect(alters[0].replace(/\s+/g, " ").trim()).toBe(
      "ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'email' CHECK (kind IN ('email', 'ip')), " +
        "ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()",
    );
    const rl = addedColumns.filter((c) => c.table === "login_rate_limits");
    expect(rl.map((c) => c.column)).toEqual(["kind", "updated_at"]);
    for (const c of rl) expect(c.definition).toMatch(/NOT NULL DEFAULT/);
  });

  it("never drops or rewrites anything outside the commented rollback", () => {
    const allowed = tx.replace(/ON DELETE SET NULL/g, "").replace(/DROP TRIGGER IF EXISTS \w+_touch_updated_at ON/g, "");
    expect(allowed).not.toMatch(/\bDROP\b|\bDELETE\b|\bTRUNCATE\b|ALTER COLUMN|RENAME/i);
  });
});
