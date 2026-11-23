import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { CredentialRole } from "@/services/auth";
import { AUDIT_ACTOR_ROLES } from "@/mappers/auditEvent";

/**
 * Rol «mapper» — `docs/sql/SQL_M_rol_mapeo.sql`: forma y alcance del script (su efecto real en Postgres está en
 * `mapperRoleDdl.pg.test.ts`). `Record<CredentialRole, true>` hace fallar tsc si se añade un rol y no se lista aquí.
 */
const ROLES: Record<CredentialRole, true> = { admin: true, employee: true, mapper: true };
const sql = readFileSync(path.resolve(process.cwd(), "docs/sql/SQL_M_rol_mapeo.sql"), "utf8");
const noComments = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const quoted = (list: string): string[] => [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort();

describe("SQL_M_rol_mapeo.sql", () => {
  it("una sola transacción con lock_timeout, y la verificación va después del COMMIT", () => {
    expect(noComments).toMatch(/^BEGIN;\s*$/m);
    expect(noComments).toMatch(/^SET LOCAL lock_timeout = '5s';\s*$/m);
    const [tx = "", verification = ""] = noComments.split(/^COMMIT;\s*$/m);
    expect(tx).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP TABLE|TRUNCATE)\b/i);
    expect(verification).not.toMatch(/\b(ALTER|INSERT|UPDATE|DELETE|DROP|CREATE)\b/i);
  });

  it("staff_users.role admite exactamente los tres roles del tipo", () => {
    const m = noComments.match(/ALTER TABLE public\.staff_users\s+ADD CONSTRAINT staff_users_role_check CHECK \(role IN \(([^)]*)\)\)/);
    expect(m, "falta el CHECK de staff_users").not.toBeNull();
    expect(quoted(m![1])).toEqual(Object.keys(ROLES).sort());
  });

  it("audit_events.actor_role admite exactamente los roles de la auditoría (incluye mapper)", () => {
    const m = noComments.match(/ALTER TABLE public\.audit_events\s+ADD CONSTRAINT audit_events_actor_role_check CHECK \(actor_role IN \(([^)]*)\)\)/);
    expect(m, "falta el CHECK de audit_events").not.toBeNull();
    expect(quoted(m![1])).toEqual([...AUDIT_ACTOR_ROLES].sort());
  });

  it("no toca los bloqueos de edición: el mapper nunca los toma", () => {
    expect(noComments).not.toMatch(/consultation_edit_locks/);
  });
});
