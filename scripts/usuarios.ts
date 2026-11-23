/**
 * usuarios.ts — alta, baja y contraseñas del personal en `staff_users`
 * (T8, microtarea 8.4; `docs/AUDIT_REPORT.md` §13.2-E). Lo corre Jean en su
 * máquina. Desde U1 (`docs/PLAN_USUARIOS_PANEL.md`) las reglas, el SQL y las
 * transacciones viven en `src/services/staffAdmin.ts`, compartido con el panel
 * web; este archivo es la interfaz de terminal y el respaldo de emergencia.
 *
 * ## Uso (desde la raíz del proyecto)
 *
 *     export DATABASE_URL=...          # Supabase, modo Transaction (6543), SIN ?sslmode
 *     export SUPABASE_DB_CA_CERT="$(cat prod-ca-2021.crt)"
 *     npx tsx scripts/usuarios.ts crear --email ana@clinica.co --nombre "Ana Pérez" --rol recepcion
 *     npx tsx scripts/usuarios.ts resetear        --email ana@clinica.co
 *     npx tsx scripts/usuarios.ts desactivar      --email ana@clinica.co
 *     npx tsx scripts/usuarios.ts reactivar       --email ana@clinica.co
 *     npx tsx scripts/usuarios.ts cerrar-sesiones --email ana@clinica.co
 *     npx tsx scripts/usuarios.ts listar
 *     npx tsx scripts/usuarios.ts --ayuda
 *
 * `--rol`: `admin`, `employee` o `recepcion` (= `employee`), `mapper` o `mapeo` (= `mapper`). Contra un Postgres
 * local (`localhost`) no hace falta el CA; contra cualquier otro host, sí: la
 * conexión se verifica siempre (como `src/services/db.ts`).
 *
 * ## Contraseñas
 *
 * `crear` y `resetear` piden la contraseña por teclado, dos veces y sin mostrarla
 * (mismas reglas que «Cambiar contraseña»: 10 a 128 caracteres). Es la definitiva:
 * no hay clave temporal ni cambio forzado. A la BD solo va su hash scrypt
 * (`hashPassword`, parámetros vigentes) con `must_change_password = false`.
 * Nunca se imprime, ni la contraseña ni el hash; no va a disco ni a logs. No se
 * recibe por argumento (quedaría en el historial del shell y en `ps`): sin una
 * terminal con teclado estos dos comandos se niegan.
 *
 * ## Qué hace cada comando en la BD (una transacción con su evento de auditoría)
 *
 * | Comando           | Cambio                                                    | `audit_events`           |
 * |-------------------|-----------------------------------------------------------|--------------------------|
 * | `crear`           | fila nueva, `must_change_password = false`                | `staff.user_created`     |
 * | `resetear`        | hash nuevo (la contraseña que escribe la persona operadora)| `staff.password_reset`  |
 * | `desactivar`      | `active = false` + `session_epoch + 1`                    | `staff.user_deactivated` |
 * | `reactivar`       | `active = true`                                           | `staff.user_reactivated` |
 * | `cerrar-sesiones` | `session_epoch + 1`                                       | `staff.sessions_revoked` |
 * | `listar`          | — (sin hashes)                                            | —                        |
 *
 * El evento lleva `actor_role = 'system'`, `actor_user_id` NULL (lo hizo el
 * script, no una sesión) y el id del usuario afectado en `related_id`: nunca el
 * correo ni el nombre. Cambiar el hash ya invalida las sesiones de esa persona
 * (el `sv` del token lo incluye, §13.2-C); `desactivar` sube además el epoch
 * para que reactivar a alguien no reviva tokens viejos. La app ve cada cambio en
 * ≤ 60 s (caché por instancia de `staffUserStore.ts`). `desactivar` se niega a
 * dejar la tabla sin ningún admin activo.
 *
 * Importa de `src/` por ruta relativa; los `@/` internos de `auditEvent.ts`
 * los resuelve `tsx` con los `paths` de `tsconfig.json`.
 */
import { parseArgs } from "node:util";
import { Pool } from "pg";
import { hashPassword } from "../src/services/passwordHash";
import { overridingDatabaseUrlParams, overridingParamsMessage } from "../src/mappers/databaseUrl";
import { charLength } from "../src/schemas/staffUser";
import {
  INVISIBLE,
  SYSTEM_ACTOR,
  parseDisplayName,
  parseEmail,
  type StaffRole,
} from "../src/mappers/staffAdminRules";
import {
  createStaffUser,
  listStaffUserRows,
  resetStaffPassword,
  revokeStaffSessions,
  setStaffActive,
  type Db,
} from "../src/services/staffAdmin";
import { chosenPasswordSchema } from "../src/schemas/staffUserAdmin";

// U1: the rules, the SQL and the transactions live in `src/services/staffAdmin.ts`
// (shared with the web panel). Re-exported so `usuariosScript.test.ts` pins them here too.
export { parseDisplayName, parseEmail, staffAuditParams } from "../src/mappers/staffAdminRules";
export type { StaffAuditEventName, StaffRole } from "../src/mappers/staffAdminRules";
export type { Db, DbClient } from "../src/services/staffAdmin";
export {
  DEACTIVATE_STAFF_USER_SQL,
  INSERT_STAFF_AUDIT_SQL,
  INSERT_STAFF_USER_SQL,
  LIST_STAFF_USERS_SQL,
  LOCK_ACTIVE_ADMINS_SQL,
  LOCK_STAFF_USER_SQL,
  REACTIVATE_STAFF_USER_SQL,
  RESET_STAFF_PASSWORD_SQL,
  REVOKE_STAFF_SESSIONS_SQL,
  TX_SETUP_SQL,
} from "../src/services/staffAdminSql";

// ── Comandos ───────────────────────────────────────────────────────────────

export type Command =
  | { kind: "crear"; email: string; displayName: string; role: StaffRole }
  | { kind: "resetear" | "desactivar" | "reactivar" | "cerrar-sesiones"; email: string }
  | { kind: "listar" }
  | { kind: "ayuda" };

export const USAGE = `Uso:
  npx tsx scripts/usuarios.ts crear --email <correo> --nombre "<nombre visible>" --rol admin|recepcion
  npx tsx scripts/usuarios.ts resetear|desactivar|reactivar|cerrar-sesiones --email <correo>
  npx tsx scripts/usuarios.ts listar
'crear' y 'resetear' piden la contraseña por teclado (dos veces, sin mostrarla); es la definitiva.
Variables: DATABASE_URL (obligatoria), SUPABASE_DB_CA_CERT (obligatoria salvo Postgres local).`;

const ROLE_ALIASES: Readonly<Record<string, StaffRole>> = { admin: "admin", employee: "employee", recepcion: "employee", mapper: "mapper", mapeo: "mapper" };
const EMAIL_COMMANDS = new Set(["resetear", "desactivar", "reactivar", "cerrar-sesiones"]);

/** `argv` sin `node` ni el script. Nunca lanza: un error es `{ error }` con el mensaje para la persona. */
export function parseCommand(argv: readonly string[]): Command | { error: string } {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      tokens: true,
      options: { email: { type: "string" }, nombre: { type: "string" }, rol: { type: "string" }, ayuda: { type: "boolean" } },
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Argumentos inválidos." };
  }
  const { values, positionals, tokens } = parsed;
  const names = tokens.flatMap((t) => (t.kind === "option" ? [t.name] : []));
  const repeated = names.find((name, i) => names.indexOf(name) !== i);
  if (repeated) return { error: `--${repeated} aparece más de una vez.` };
  if (positionals.length === 0 && names.every((n) => n === "ayuda")) return { kind: "ayuda" };
  if (values.ayuda) return { error: "--ayuda va solo, sin comando ni otras opciones." };
  if (positionals.length === 0) return { error: "Falta el comando (crear, resetear, desactivar, reactivar, cerrar-sesiones o listar)." };
  if (positionals.length > 1) return { error: `Un solo comando por vez (recibí: ${positionals.join(" ")}).` };
  const kind = positionals[0];

  if (kind === "listar") {
    if (values.email !== undefined || values.nombre !== undefined || values.rol !== undefined) {
      return { error: "`listar` no recibe opciones." };
    }
    return { kind };
  }
  if (kind !== "crear" && !EMAIL_COMMANDS.has(kind)) return { error: `Comando desconocido: ${kind}.` };

  if (values.email === undefined) return { error: "Falta --email." };
  const email = parseEmail(values.email);
  if (email === null) return { error: "--email no es un correo válido (sin espacios, un solo @, ≤ 254 caracteres)." };

  if (kind !== "crear") {
    if (values.nombre !== undefined || values.rol !== undefined) return { error: `\`${kind}\` solo recibe --email.` };
    return { kind: kind as "resetear" | "desactivar" | "reactivar" | "cerrar-sesiones", email };
  }

  if (values.nombre === undefined) return { error: "Falta --nombre." };
  const displayName = parseDisplayName(values.nombre);
  if (displayName === null) return { error: "--nombre debe tener de 1 a 80 caracteres, sin caracteres de control." };
  if (values.rol === undefined) return { error: "Falta --rol (admin o recepcion)." };
  const role = Object.prototype.hasOwnProperty.call(ROLE_ALIASES, values.rol) ? ROLE_ALIASES[values.rol] : undefined;
  if (role === undefined) return { error: "--rol debe ser admin, recepcion o mapeo." };
  return { kind, email, displayName, role };
}

// ── Conexión ───────────────────────────────────────────────────────────────

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/**
 * TLS verificado con el CA de Supabase (como `db.ts`); sin TLS solo contra un
 * Postgres local (`localhost`/loopback). Lanza si falta el CA para un host
 * remoto o si la URL podría cambiar el host o el TLS: nunca
 * `rejectUnauthorized: false`.
 */
export function sslFor(databaseUrl: string, ca: string | undefined): false | { rejectUnauthorized: true; ca: string } {
  // F-04 — the same rule as the app's pool (`src/mappers/databaseUrl.ts`).
  const overriding = overridingDatabaseUrlParams(databaseUrl);
  if (overriding.length > 0) throw new Error(overridingParamsMessage(overriding, "el script"));
  const url = new URL(databaseUrl);
  if (url.hostname === "") throw new Error("DATABASE_URL sin host: indíquelo en la URL (postgresql://usuario:clave@host:puerto/bd).");
  if (ca) return { rejectUnauthorized: true, ca };
  if (LOCAL_HOSTS.has(url.hostname)) return false;
  throw new Error(
    "Falta SUPABASE_DB_CA_CERT: la conexión a un host remoto se verifica siempre. Descárguelo en Supabase " +
      "(Project Settings → Database → SSL Configuration) y expórtelo: export SUPABASE_DB_CA_CERT=\"$(cat prod-ca-2021.crt)\"",
  );
}

// ── Ejecución ──────────────────────────────────────────────────────────────

export interface Io {
  /** stdout: la tabla de `listar`. */
  out(text: string): void;
  /** stderr: todo lo demás. */
  err(text: string): void;
  /** ¿hay una terminal con teclado (stdin)? Sin ella no se puede pedir una contraseña sin mostrarla. */
  isTTY: boolean;
  /** Pide un texto sin mostrarlo; rechaza si la persona cancela (Ctrl+C). */
  askPassword(prompt: string): Promise<string>;
}
export interface Deps {
  db: Db;
  io: Io;
  hash(password: string): Promise<string>;
}

/** Comandos que piden una contraseña: solo con una terminal. */
export function asksPassword(command: Command): boolean {
  return command.kind === "crear" || command.kind === "resetear";
}

/** Texto de una celda de terminal: sin invisibles (la tabla admite, p. ej., un tabulador en el nombre). */
function cell(value: string): string {
  return value.replace(new RegExp(INVISIBLE.source, "gu"), "?");
}

function formatDate(value: unknown): string {
  return value instanceof Date ? value.toLocaleString("es-CO", { timeZone: "America/Bogota" }) : "nunca";
}

/** La tabla de `listar`. Recibe solo las columnas de `LIST_STAFF_USERS_SQL`. */
export function formatUserList(rows: readonly Record<string, unknown>[]): string {
  if (rows.length === 0) return "No hay usuarios en staff_users.";
  const header = ["correo", "nombre", "rol", "estado", "contraseña", "último ingreso (Bogotá)"];
  const lines = rows.map((r) => [
    cell(String(r.email)),
    cell(String(r.display_name)),
    r.role === "employee" ? "recepcion" : cell(String(r.role)),
    r.active ? "activo" : "DESACTIVADO",
    r.must_change_password ? "por cambiar" : "propia",
    formatDate(r.last_login_at),
  ]);
  const widths = header.map((h, i) => Math.max(charLength(h), ...lines.map((l) => charLength(l[i]))));
  const pad = (cols: string[]) => cols.map((c, i) => c + " ".repeat(widths[i] - charLength(c))).join("  ").trimEnd();
  return [pad(header), pad(widths.map((w) => "-".repeat(w))), ...lines.map(pad)].join("\n");
}

/** La contraseña de la persona, escrita dos veces; `null` (con su motivo en stderr) si no sirve: no se toca la BD. */
export async function askNewPassword(io: Io, email: string): Promise<string | null> {
  io.err(`Contraseña para ${email} (10 a 128 caracteres; no se muestra al escribir):`);
  const first = chosenPasswordSchema.safeParse(await io.askPassword("Contraseña: "));
  if (!first.success) {
    io.err(`${first.error.issues[0]?.message ?? "Contraseña inválida."} No se cambió nada.`);
    return null;
  }
  if ((await io.askPassword("Repita la contraseña: ")).trim() !== first.data) {
    io.err("Las contraseñas no coinciden. No se cambió nada.");
    return null;
  }
  return first.data;
}

const APP_DELAY_NOTE = "La app lo verá en ≤ 60 s (caché por instancia).";

/**
 * Lo que se resuelve sin BD: la ayuda, y la negativa si el comando pide una
 * contraseña y no hay una terminal con teclado. Devuelve el código de salida,
 * o `null` si hay que seguir.
 */
export function preflight(command: Command, io: Io): number | null {
  if (command.kind === "ayuda") {
    io.err(USAGE);
    return 0;
  }
  if (!asksPassword(command) || io.isTTY) return null;
  io.err(
    "No hay una terminal con teclado: la contraseña se escribe sin mostrarla y no se acepta por argumento ni por tubería.\n" +
      "Corra el comando directamente en la terminal. No se cambió nada.",
  );
  return 1;
}

/** Devuelve el código de salida: 0 hecho (o nada que hacer), 1 rechazado o error. */
export async function runCommand(command: Command, deps: Deps): Promise<number> {
  const { db, io } = deps;
  const early = preflight(command, io);
  if (early !== null) return early;
  if (command.kind === "ayuda") return 0; // ya respondida; estrecha el tipo

  const target = "email" in command ? { email: command.email } : null;
  switch (command.kind) {
    case "crear": {
      const password = await askNewPassword(io, command.email);
      if (password === null) return 1;
      const pw = { hash: deps.hash, newPassword: () => password };
      const role = command.role;
      const created = await createStaffUser(db, SYSTEM_ACTOR, { email: command.email, displayName: command.displayName, role }, pw);
      if (!created.ok) {
        io.err(`Ya existe un usuario con el correo ${command.email}. Para una contraseña nueva use \`resetear\`.`);
        return 1;
      }
      io.err(`Usuario creado: ${command.email} (${role === "employee" ? "recepcion" : role === "mapper" ? "mapeo" : "admin"}), id ${created.id}.`);
      io.err("Entréguele el correo y la contraseña en persona (no por chat). Es la definitiva: no se le pide cambiarla.");
      return 0;
    }

    case "resetear": {
      const password = await askNewPassword(io, command.email);
      if (password === null) return 1;
      const row = await resetStaffPassword(db, SYSTEM_ACTOR, target!, { hash: deps.hash, newPassword: () => password });
      if (!row.ok) {
        io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
        return 1;
      }
      io.err(`Contraseña reseteada: ${command.email}. Sus sesiones abiertas quedan cerradas. ${APP_DELAY_NOTE}`);
      if (!row.active) io.err("OJO: el usuario sigue DESACTIVADO; no podrá entrar hasta `reactivar`.");
      return 0;
    }

    case "desactivar": {
      const result = await setStaffActive(db, SYSTEM_ACTOR, target!, false);
      if (result === "not_found") io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
      if (result === "already") io.err(`${command.email} ya estaba desactivado. No se cambió nada.`);
      if (result === "last_admin") {
        io.err(`${command.email} es el único admin activo: desactivarlo dejaría la app sin administración. Cree otro admin antes.`);
      }
      // `self` no ocurre aquí: el script actúa como `system`, no como una persona.
      if (result === "self") io.err(`No se puede desactivar a ${command.email} desde su propia sesión. No se cambió nada.`);
      if (result === "done") io.err(`Desactivado: ${command.email}. Sus sesiones abiertas quedan cerradas. ${APP_DELAY_NOTE}`);
      return result === "done" || result === "already" ? 0 : 1;
    }

    case "reactivar": {
      const result = await setStaffActive(db, SYSTEM_ACTOR, target!, true);
      if (result === "not_found") io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
      if (result === "already") io.err(`${command.email} ya estaba activo. No se cambió nada.`);
      if (result === "done") {
        io.err(`Reactivado: ${command.email}. Entra con su contraseña de antes; si no la recuerda, use \`resetear\`. ${APP_DELAY_NOTE}`);
      }
      return result === "not_found" ? 1 : 0;
    }

    case "cerrar-sesiones": {
      const revoked = await revokeStaffSessions(db, SYSTEM_ACTOR, target!);
      if (!revoked.ok) {
        io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
        return 1;
      }
      io.err(`Sesiones cerradas: ${command.email} tendrá que volver a entrar en todos sus equipos. ${APP_DELAY_NOTE}`);
      return 0;
    }

    case "listar": {
      io.out(formatUserList(await listStaffUserRows(db)));
      return 0;
    }
  }
}

/** Lee una línea de la terminal sin mostrarla (modo raw). Ctrl+C cancela; el texto nunca se imprime. */
function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let typed = "";
    process.stderr.write(prompt);
    const finish = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stderr.write("\n");
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return finish(), resolve(typed);
        if (ch === "\u0003") return finish(), reject(new Error("Cancelado. No se cambió nada."));
        if (ch === "\u007f" || ch === "\b") typed = [...typed].slice(0, -1).join("");
        else if (ch >= " ") typed += ch;
      }
    };
    stdin.setEncoding("utf8");
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function main(): Promise<void> {
  const command = parseCommand(process.argv.slice(2));
  if ("error" in command) {
    console.error(`${command.error}\n\n${USAGE}`);
    process.exit(2);
  }
  const io: Io = {
    out: (text) => process.stdout.write(`${text}\n`),
    err: (text) => process.stderr.write(`${text}\n`),
    isTTY: process.stdin.isTTY === true,
    askPassword: askHidden,
  };
  // Antes de pedir la conexión: sin DATABASE_URL la ayuda y la negativa igual se ven.
  const early = preflight(command, io);
  if (early !== null) {
    process.exitCode = early;
    return;
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("Falta DATABASE_URL (Supabase, modo Transaction, puerto 6543).");
  const pool = new Pool({
    connectionString: url,
    ssl: sslFor(url, process.env.SUPABASE_DB_CA_CERT),
    max: 1,
    connectionTimeoutMillis: 10_000,
    application_name: "scripts/usuarios.ts",
  });
  try {
    process.exitCode = await runCommand(command, { db: pool, io, hash: hashPassword });
  } finally {
    await pool.end();
  }
}

// `main` no corre bajo Vitest (convención de `buscar-cedula-provet.ts`).
if (!process.env.VITEST) {
  main().catch((e: unknown) => {
    // Solo el mensaje: un error de pg puede citar parámetros, y uno de ellos es el hash.
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
