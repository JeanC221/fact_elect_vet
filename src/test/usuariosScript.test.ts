import { afterEach, describe, expect, it, vi } from "vitest";
import { sanitizeAuditEvent } from "@/mappers/auditEvent";
import { staffUserRowSchema } from "@/schemas/staffUser";
import {
  DEACTIVATE_STAFF_USER_SQL,
  INSERT_STAFF_AUDIT_SQL,
  INSERT_STAFF_USER_SQL,
  LIST_STAFF_USERS_SQL,
  LOCK_ACTIVE_ADMINS_SQL,
  LOCK_STAFF_USER_SQL,
  REACTIVATE_STAFF_USER_SQL,
  RESET_STAFF_PASSWORD_SQL,
  REVOKE_STAFF_SESSIONS_SQL,
  formatUserList,
  parseCommand,
  parseDisplayName,
  parseEmail,
  runCommand,
  sslFor,
  staffAuditParams,
  type Command,
  type DbClient,
  type Deps,
  type StaffAuditEventName,
} from "../../scripts/usuarios";

/**
 * T8 (8.4): `scripts/usuarios.ts`. The pure parts, plus `runCommand` against a
 * scripted fake database: the password is typed (twice, hidden) and never printed,
 * the hash never leaves towards the terminal, and each change goes in one
 * transaction with its audit row.
 */

const USER_ID = "7d0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const ADMIN_2 = "0a0c1d2e-3f40-4a5b-8c6d-7e8f9a0b1c2d";
const PASSWORD = "Abcd-Efgh-Jkmn-Pqrs-Tuvw";
const HASH = "scrypt.131072.8.1.c2FsdHNhbHRzYWx0c2FsdA.ZGVyaXZlZGRlcml2ZWRkZXJpdmVkZGVyaXZlZDEyMw";

type Responder = (sql: string, params: unknown[] | undefined) => { rows: Record<string, unknown>[]; rowCount?: number } | Error;

function harness(responder: Responder, isTTY = true, typed: string[] = []) {
  const queries: { sql: string; params: unknown[] | undefined }[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const released: (boolean | undefined)[] = [];
  const prompts: string[] = [];
  let connects = 0;
  const client: DbClient = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql)) return { rows: [], rowCount: null };
      const r = responder(sql, params);
      if (r instanceof Error) throw r;
      return { rows: r.rows, rowCount: r.rowCount ?? r.rows.length };
    },
    release(destroy) {
      released.push(destroy);
    },
  };
  const hash = vi.fn(async () => HASH);
  const deps: Deps = {
    db: {
      async connect() {
        connects += 1;
        return client;
      },
    },
    io: { out: (t) => out.push(t), err: (t) => err.push(t), isTTY, askPassword: async (p) => (prompts.push(p), typed.length > 0 ? typed.shift()! : PASSWORD) },
    hash,
  };
  return { deps, queries, out, err, released, hash, prompts, connects: () => connects };
}

const statements = (qs: { sql: string }[]) => qs.map((q) => q.sql.split("\n")[0]);
const allText = (h: { out: string[]; err: string[] }) => [...h.out, ...h.err].join("\n");

afterEach(() => vi.restoreAllMocks());

describe("parseCommand", () => {
  it("parses every command", () => {
    expect(parseCommand(["crear", "--email", " Ana@Clinica.CO ", "--nombre", "  Ana Pérez ", "--rol", "recepcion"])).toEqual({
      kind: "crear", email: "ana@clinica.co", displayName: "Ana Pérez", role: "employee",
    });
    expect(parseCommand(["crear", "--email=jean@x.co", "--nombre=Jean", "--rol=admin"])).toMatchObject({ role: "admin" });
    expect(parseCommand(["crear", "--email=a@x.co", "--nombre=A", "--rol=employee"])).toMatchObject({ role: "employee" });
    expect(parseCommand(["crear", "--email=a@x.co", "--nombre=A", "--rol=mapeo"])).toMatchObject({ role: "mapper" });
    expect(parseCommand(["crear", "--email=a@x.co", "--nombre=A", "--rol=mapper"])).toMatchObject({ role: "mapper" });
    for (const kind of ["resetear", "desactivar", "reactivar", "cerrar-sesiones"]) {
      expect(parseCommand([kind, "--email", "ana@clinica.co"])).toEqual({ kind, email: "ana@clinica.co" });
    }
    expect(parseCommand(["listar"])).toEqual({ kind: "listar" });
    expect(parseCommand([])).toEqual({ kind: "ayuda" });
    expect(parseCommand(["--ayuda"])).toEqual({ kind: "ayuda" });
  });

  it("rejects anything else with a message, never throws", () => {
    const bad: string[][] = [
      ["borrar", "--email", "a@x.co"], // there is no delete: users are deactivated
      ["crear", "--email", "a@x.co", "--nombre", "A"], // no role
      ["crear", "--email", "a@x.co", "--rol", "admin"], // no name
      ["crear", "--email", "a@x.co", "--nombre", "A", "--rol", "superadmin"],
      ["crear", "--email", "a@x.co", "--nombre", "A", "--rol", "toString"], // prototype key
      ["crear", "--email", "no-es-correo", "--nombre", "A", "--rol", "admin"],
      ["crear", "--email", "a@x.co", "--nombre", "   ", "--rol", "admin"],
      ["crear", "--email", "a@x.co", "--nombre", "A", "--rol", "admin", "--contrasena", "x"], // unknown option
      ["resetear"],
      ["resetear", "--email", "a@x.co", "--rol", "admin"],
      ["listar", "--email", "a@x.co"],
      ["listar", "resetear"],
      ["crear", "--email"], // option without value
      ["desactivar", "--email", "ana@x.co", "--email", "jean@x.co"], // repeated: parseArgs would keep the last one
      ["--email", "ana@x.co", "--rol", "admin"], // command forgotten: not «help, exit 0»
      ["listar", "--ayuda"],
    ];
    for (const argv of bad) {
      const parsed = parseCommand(argv);
      expect(parsed, argv.join(" ")).toHaveProperty("error");
      expect((parsed as { error: string }).error.length).toBeGreaterThan(0);
    }
  });

  it("validates email and name like the table and staffUserRowSchema do", () => {
    expect(parseEmail("Ana@X.co")).toBe("ana@x.co");
    expect(parseEmail("a b@x.co")).toBeNull();
    expect(parseEmail("a@b@x.co")).toBeNull();
    expect(parseEmail(`${"a".repeat(250)}@x.co`)).toBeNull();
    expect(parseDisplayName("x".repeat(80))).toBe("x".repeat(80));
    expect(parseDisplayName("x".repeat(81))).toBeNull();
    expect(parseDisplayName("😀".repeat(80))).toBe("😀".repeat(80)); // code points, not UTF-16 units
    expect(parseDisplayName("Ana\tPérez")).toBeNull();
    expect(parseDisplayName("Ana\u001b[31m")).toBeNull();
    expect(parseDisplayName("Ana\u202Enimda")).toBeNull(); // RTL override: would display as «Anaadmin»
    expect(parseDisplayName("Ana\u200BPérez")).toBeNull(); // zero width
    expect(parseDisplayName("Ana\u2028Pérez")).toBeNull(); // line separator
    expect(parseEmail("ana\u001b[2J@x.co")).toBeNull(); // the table's CHECK only rejects [:space:]
    expect(parseEmail("ana\u202E@x.co")).toBeNull();
    expect(parseEmail("ana\u007f@x.co")).toBeNull();
    expect(parseDisplayName(" Ana ")).toBe("Ana");

    // Whatever the parser accepts, the row schema the app reads with accepts too.
    const parsed = parseCommand(["crear", "--email", " Ana@Clinica.CO ", "--nombre", " Ána 😀 ", "--rol", "recepcion"]) as Extract<Command, { kind: "crear" }>;
    const row = {
      id: USER_ID, email: parsed.email, display_name: parsed.displayName, role: parsed.role, password_hash: HASH,
      active: true, must_change_password: true, session_epoch: 0, created_at: new Date(), updated_at: new Date(),
      password_changed_at: null, last_login_at: null,
    };
    expect(staffUserRowSchema.safeParse(row).success).toBe(true);
  });
});

describe("sslFor", () => {
  it("verifies TLS with the CA whenever it is given", () => {
    expect(sslFor("postgresql://u:p@db.x.supabase.co:6543/postgres", "CA")).toEqual({ rejectUnauthorized: true, ca: "CA" });
    expect(sslFor("postgresql://u:p@localhost/db", "CA")).toEqual({ rejectUnauthorized: true, ca: "CA" });
  });
  it("allows plain connections only to a local Postgres", () => {
    for (const url of ["postgresql://u:p@localhost:5432/db", "postgresql://u@127.0.0.1/db", "postgresql://u@[::1]:5432/db"]) {
      expect(sslFor(url, undefined), url).toBe(false);
    }
    // No host in the URL ⇒ pg falls back to PGHOST, which could be anything.
    expect(() => sslFor("postgresql:///db", undefined)).toThrow(/sin host/);
    expect(() => sslFor("postgresql://u:p@aws-0-us-east-2.pooler.supabase.com:6543/postgres", undefined)).toThrow(/SUPABASE_DB_CA_CERT/);
    expect(() => sslFor("postgresql://u:p@localhost.evil.co/db", undefined)).toThrow(/SUPABASE_DB_CA_CERT/);
    expect(() => sslFor("no es url", undefined)).toThrow(/DATABASE_URL/);
  });
  it("rejects URL parameters that pg applies on top of the ssl option or that change the host", () => {
    for (const q of ["sslmode=disable", "ssl=no-verify", "sslmode=require", "SSLROOTCERT=x", "host=db.x.supabase.co", "hostaddr=1.2.3.4", "uselibpqcompat=true"]) {
      expect(() => sslFor(`postgresql://u:p@localhost/db?${q}`, undefined), q).toThrow(/Quite de DATABASE_URL/);
      expect(() => sslFor(`postgresql://u:p@db.x.supabase.co/db?${q}`, "CA"), q).toThrow(/Quite de DATABASE_URL/);
    }
    expect(sslFor("postgresql://u:p@db.x.supabase.co:6543/postgres?application_name=x", "CA")).toEqual({ rejectUnauthorized: true, ca: "CA" });
  });
});

describe("audit rows", () => {
  const events: StaffAuditEventName[] = [
    "staff.user_created", "staff.password_reset", "staff.user_deactivated", "staff.user_reactivated", "staff.sessions_revoked",
  ];
  it("survive sanitizeAuditEvent unchanged and carry no personal data", () => {
    expect(INSERT_STAFF_AUDIT_SQL).toMatch(/'ok', 'system'/);
    for (const event of events) {
      const [name, relatedId, detail] = staffAuditParams(event, USER_ID, "employee");
      const clean = sanitizeAuditEvent({
        event: name, outcome: "ok", actor_role: "system", related_id: relatedId,
        detail: detail === null ? null : JSON.parse(detail as string),
      });
      expect(clean, event).not.toBeNull();
      expect(clean!.event).toBe(event);
      expect(clean!.related_id).toBe(USER_ID);
      expect(clean!.detail).toEqual(event === "staff.user_created" ? { role: "employee" } : null);
    }
  });
  it("throws (and so rolls the transaction back) if the allow-list refuses the row", () => {
    expect(() => staffAuditParams("staff.Bad Name" as StaffAuditEventName, USER_ID)).toThrow(/auditoría inválido/);
    expect(() => staffAuditParams("staff.user_created", "x".repeat(101))).toThrow(/auditoría inválido/);
  });
});

describe("runCommand", () => {
  it("crear: asks the password twice, one transaction (user + audit), the password and the hash never printed", async () => {
    const logs = [vi.spyOn(console, "log"), vi.spyOn(console, "error"), vi.spyOn(console, "warn"), vi.spyOn(console, "info")];
    const h = harness((sql) => (sql === INSERT_STAFF_USER_SQL ? { rows: [{ id: USER_ID }] } : { rows: [] }));
    const cmd: Command = { kind: "crear", email: "ana@clinica.co", displayName: "Ana Pérez", role: "employee" };
    expect(await runCommand(cmd, h.deps)).toBe(0);

    expect(statements(h.queries)).toEqual([
      "BEGIN", "SET LOCAL lock_timeout = '5s'", "SET LOCAL statement_timeout = '15s'",
      INSERT_STAFF_USER_SQL.split("\n")[0], INSERT_STAFF_AUDIT_SQL.split("\n")[0], "COMMIT",
    ]);
    expect(h.queries[3].params).toEqual(["ana@clinica.co", "Ana Pérez", "employee", HASH]);
    expect(INSERT_STAFF_USER_SQL).toMatch(/\$4, false\)/);
    expect(h.prompts).toEqual(["Contraseña: ", "Repita la contraseña: "]);
    expect(h.queries[4].params).toEqual(["staff.user_created", USER_ID, JSON.stringify({ role: "employee" })]);
    expect(h.hash).toHaveBeenCalledWith(PASSWORD);

    // The typed password: never printed, never sent to the database (only its hash).
    expect(allText(h)).not.toContain(PASSWORD);
    expect(JSON.stringify(h.queries)).not.toContain(PASSWORD);
    // The hash: only towards the database.
    expect(allText(h)).not.toContain(HASH);
    expect(allText(h)).not.toContain("scrypt.");
    // No personal data in the audit row.
    expect(JSON.stringify(h.queries[4].params)).not.toMatch(/ana@|Ana Pérez/);
    for (const spy of logs) expect(spy).not.toHaveBeenCalled();
    expect(h.released).toEqual([undefined]);
  });

  it("crear and resetear refuse without a terminal before asking, hashing or connecting", async () => {
    for (const cmd of [
      { kind: "crear", email: "a@x.co", displayName: "A", role: "admin" },
      { kind: "resetear", email: "a@x.co" },
    ] as Command[]) {
      const h = harness(() => ({ rows: [] }), false);
      expect(await runCommand(cmd, h.deps)).toBe(1);
      expect(h.connects()).toBe(0);
      expect(h.hash).not.toHaveBeenCalled();
      expect(h.prompts).toEqual([]);
      expect(h.out).toEqual([]);
      expect(h.err.join("\n")).toMatch(/No hay una terminal/);
    }
  });

  it("the other commands run without a TTY (they ask for nothing)", async () => {
    const h = harness((sql) => (sql === REVOKE_STAFF_SESSIONS_SQL ? { rows: [{ id: USER_ID }] } : { rows: [] }), false);
    expect(await runCommand({ kind: "cerrar-sesiones", email: "a@x.co" }, h.deps)).toBe(0);
  });

  it("crear: a duplicate email rolls back and says so", async () => {
    const dup = Object.assign(new Error('duplicate key value violates unique constraint "staff_users_email_key"'), { code: "23505" });
    const h = harness((sql) => (sql === INSERT_STAFF_USER_SQL ? dup : { rows: [] }));
    expect(await runCommand({ kind: "crear", email: "a@x.co", displayName: "A", role: "admin" }, h.deps)).toBe(1);
    expect(statements(h.queries).at(-1)).toBe("ROLLBACK");
    expect(h.queries.some((q) => q.sql === INSERT_STAFF_AUDIT_SQL)).toBe(false);
    expect(h.out).toEqual([]);
    expect(h.err.join("\n")).toMatch(/Ya existe/);
    expect(h.released).toEqual([true]);
  });

  it("crear: any other database error propagates after ROLLBACK", async () => {
    const h = harness((sql) => (sql === INSERT_STAFF_AUDIT_SQL ? new Error("boom") : { rows: [{ id: USER_ID }] }));
    await expect(runCommand({ kind: "crear", email: "a@x.co", displayName: "A", role: "admin" }, h.deps)).rejects.toThrow("boom");
    expect(statements(h.queries).at(-1)).toBe("ROLLBACK");
    expect(h.out).toEqual([]);
  });

  it("resetear: new hash (definitive), audit, nothing printed; warns if the user is inactive", async () => {
    const h = harness((sql) => (sql === RESET_STAFF_PASSWORD_SQL ? { rows: [{ id: USER_ID, active: false }] } : { rows: [] }));
    expect(await runCommand({ kind: "resetear", email: "ana@clinica.co" }, h.deps)).toBe(0);
    expect(RESET_STAFF_PASSWORD_SQL).toMatch(/must_change_password = false, session_epoch = session_epoch \+ 1/);
    const reset = h.queries.find((q) => q.sql === RESET_STAFF_PASSWORD_SQL)!;
    expect(reset.params).toEqual(["ana@clinica.co", HASH]);
    expect(h.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_SQL)!.params).toEqual(["staff.password_reset", USER_ID, null]);
    expect(allText(h)).not.toContain(PASSWORD);
    expect(allText(h)).not.toContain(HASH);
    expect(h.err.join("\n")).toMatch(/DESACTIVADO/);
  });

  it("resetear: unknown email ⇒ 1, no audit", async () => {
    const h = harness(() => ({ rows: [] }));
    expect(await runCommand({ kind: "resetear", email: "nadie@x.co" }, h.deps)).toBe(1);
    expect(h.queries.some((q) => q.sql === INSERT_STAFF_AUDIT_SQL)).toBe(false);
    expect(h.out).toEqual([]);
  });

  describe("la contraseña que se escribe", () => {
    const create: Command = { kind: "crear", email: "a@x.co", displayName: "A", role: "admin" };
    it.each([
      ["no coincide con la repetición", [PASSWORD, "otra distinta 123"], /no coinciden/],
      ["es más corta que 10 caracteres", ["corta1234"], /al menos 10/],
      ["tiene más de 128 caracteres", ["a".repeat(129)], /más de 128/],
    ])("crear y resetear con una contraseña que %s ⇒ 1, sin conectar ni tocar la BD", async (_l, typed, message) => {
      for (const cmd of [create, { kind: "resetear", email: "a@x.co" } as Command]) {
        const h = harness(() => ({ rows: [] }), true, [...typed]);
        expect(await runCommand(cmd, h.deps)).toBe(1);
        expect(h.connects()).toBe(0);
        expect(h.hash).not.toHaveBeenCalled();
        expect(h.err.join("\n")).toMatch(message);
        expect(allText(h)).not.toContain(PASSWORD);
      }
    });
    it("recorta los espacios de los extremos, como «Cambiar contraseña»", async () => {
      const h = harness((sql) => (sql === INSERT_STAFF_USER_SQL ? { rows: [{ id: USER_ID }] } : { rows: [] }), true, [`  ${PASSWORD}  `, PASSWORD]);
      expect(await runCommand(create, h.deps)).toBe(0);
      expect(h.hash).toHaveBeenCalledWith(PASSWORD);
    });
    it("si la persona cancela (Ctrl+C) no se toca la BD", async () => {
      const h = harness(() => ({ rows: [] }));
      h.deps.io.askPassword = async () => { throw new Error("Cancelado. No se cambió nada."); };
      await expect(runCommand(create, h.deps)).rejects.toThrow(/Cancelado/);
      expect(h.connects()).toBe(0);
    });
  });

  describe("desactivar", () => {
    const run = async (target: Record<string, unknown> | null, activeAdmins: string[]) => {
      const h = harness((sql) => {
        if (sql === LOCK_ACTIVE_ADMINS_SQL) return { rows: activeAdmins.map((id) => ({ id })) };
        if (sql === LOCK_STAFF_USER_SQL) return { rows: target ? [target] : [] };
        return { rows: [] };
      });
      const code = await runCommand({ kind: "desactivar", email: "ana@clinica.co" }, h.deps);
      return { code, h, sqls: h.queries.map((q) => q.sql) };
    };

    it("locks the active admins before the target, deactivates, bumps the epoch and audits", async () => {
      const { code, h, sqls } = await run({ id: USER_ID, role: "employee", active: true }, [ADMIN_2]);
      expect(code).toBe(0);
      expect(sqls.indexOf(LOCK_ACTIVE_ADMINS_SQL)).toBeLessThan(sqls.indexOf(LOCK_STAFF_USER_SQL));
      expect(DEACTIVATE_STAFF_USER_SQL).toMatch(/active = false, session_epoch = session_epoch \+ 1/);
      expect(h.queries.find((q) => q.sql === DEACTIVATE_STAFF_USER_SQL)!.params).toEqual([USER_ID]);
      expect(h.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_SQL)!.params).toEqual(["staff.user_deactivated", USER_ID, null]);
    });

    it("refuses to deactivate the last active admin", async () => {
      const { code, h, sqls } = await run({ id: USER_ID, role: "admin", active: true }, [USER_ID]);
      expect(code).toBe(1);
      expect(sqls).not.toContain(DEACTIVATE_STAFF_USER_SQL);
      expect(sqls).not.toContain(INSERT_STAFF_AUDIT_SQL);
      expect(h.err.join("\n")).toMatch(/único admin activo/);
    });

    it("deactivates an admin when another one stays active", async () => {
      const { code, sqls } = await run({ id: USER_ID, role: "admin", active: true }, [ADMIN_2, USER_ID]);
      expect(code).toBe(0);
      expect(sqls).toContain(DEACTIVATE_STAFF_USER_SQL);
    });

    it("already inactive ⇒ 0 without writing; unknown ⇒ 1", async () => {
      const already = await run({ id: USER_ID, role: "employee", active: false }, [ADMIN_2]);
      expect(already.code).toBe(0);
      expect(already.sqls).not.toContain(DEACTIVATE_STAFF_USER_SQL);
      expect(already.sqls).not.toContain(INSERT_STAFF_AUDIT_SQL);
      const unknown = await run(null, [ADMIN_2]);
      expect(unknown.code).toBe(1);
      expect(unknown.sqls).not.toContain(INSERT_STAFF_AUDIT_SQL);
    });
  });

  it("reactivar: only an inactive user, with audit", async () => {
    const h = harness((sql) => (sql === LOCK_STAFF_USER_SQL ? { rows: [{ id: USER_ID, role: "employee", active: false }] } : { rows: [] }));
    expect(await runCommand({ kind: "reactivar", email: "a@x.co" }, h.deps)).toBe(0);
    expect(h.queries.find((q) => q.sql === REACTIVATE_STAFF_USER_SQL)!.params).toEqual([USER_ID]);
    expect(h.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_SQL)!.params).toEqual(["staff.user_reactivated", USER_ID, null]);

    const active = harness((sql) => (sql === LOCK_STAFF_USER_SQL ? { rows: [{ id: USER_ID, role: "employee", active: true }] } : { rows: [] }));
    expect(await runCommand({ kind: "reactivar", email: "a@x.co" }, active.deps)).toBe(0);
    expect(active.queries.map((q) => q.sql)).not.toContain(REACTIVATE_STAFF_USER_SQL);
  });

  it("cerrar-sesiones: epoch + 1 and audit; unknown ⇒ 1", async () => {
    const h = harness((sql) => (sql === REVOKE_STAFF_SESSIONS_SQL ? { rows: [{ id: USER_ID }] } : { rows: [] }));
    expect(await runCommand({ kind: "cerrar-sesiones", email: "a@x.co" }, h.deps)).toBe(0);
    expect(REVOKE_STAFF_SESSIONS_SQL).toMatch(/session_epoch = session_epoch \+ 1/);
    expect(h.queries.find((q) => q.sql === INSERT_STAFF_AUDIT_SQL)!.params).toEqual(["staff.sessions_revoked", USER_ID, null]);
    const none = harness(() => ({ rows: [] }));
    expect(await runCommand({ kind: "cerrar-sesiones", email: "a@x.co" }, none.deps)).toBe(1);
  });

  it("listar never selects the hash", async () => {
    expect(LIST_STAFF_USERS_SQL).not.toMatch(/password_hash|\*/);
    const h = harness(() => ({
      rows: [
        { email: "jean@x.co", display_name: "Jean", role: "admin", active: true, must_change_password: false, last_login_at: new Date("2026-10-12T20:36:00Z") },
        { email: "ana@x.co", display_name: "Ana\tP", role: "employee", active: false, must_change_password: true, last_login_at: null },
      ],
    }), false);
    expect(await runCommand({ kind: "listar" }, h.deps)).toBe(0);
    const text = h.out.join("\n");
    expect(text).toMatch(/jean@x\.co\s+Jean\s+admin\s+activo\s+propia/);
    expect(text).toMatch(/ana@x\.co\s+Ana\?P\s+recepcion\s+DESACTIVADO\s+por cambiar\s+nunca/);
    expect(text).not.toContain("\t");
  });
});

describe("formatUserList", () => {
  it("says so when the table is empty", () => {
    expect(formatUserList([])).toMatch(/No hay usuarios/);
  });
});
