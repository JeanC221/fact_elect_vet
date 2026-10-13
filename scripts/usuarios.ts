/**
 * usuarios.ts — alta, baja y contraseñas del personal en `staff_users`
 * (T8, microtarea 8.4; `docs/AUDIT_REPORT.md` §13.2-E). Lo corre Jean en su
 * máquina; no hay panel web (§13.5, pregunta 3).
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
 * `--rol`: `admin`, `employee` o `recepcion` (= `employee`). Contra un Postgres
 * local (`localhost`) no hace falta el CA; contra cualquier otro host, sí: la
 * conexión se verifica siempre (como `src/services/db.ts`).
 *
 * ## Contraseñas
 *
 * `crear` y `resetear` generan una contraseña temporal aleatoria (`randomBytes`,
 * 20 caracteres de un alfabeto sin 0/O/1/l/I, en grupos de 4: ~116 bits) y la
 * imprimen UNA vez en la terminal. A la BD solo va su hash scrypt
 * (`hashPassword`, parámetros vigentes) con `must_change_password = true`.
 * Nada va a disco ni a logs, y el hash no se imprime nunca. Si la salida no es
 * una terminal (`> archivo`, `| tee`, CI) estos dos comandos se niegan: la
 * contraseña quedaría guardada en claro.
 *
 * ## Qué hace cada comando en la BD (una transacción con su evento de auditoría)
 *
 * | Comando           | Cambio                                                    | `audit_events`           |
 * |-------------------|-----------------------------------------------------------|--------------------------|
 * | `crear`           | fila nueva, `must_change_password = true`                 | `staff.user_created`     |
 * | `resetear`        | hash nuevo + `must_change_password = true`                | `staff.password_reset`   |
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
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { Pool } from "pg";
import { sanitizeAuditEvent } from "../src/mappers/auditEvent";
import { hashPassword } from "../src/services/passwordHash";
import {
  STAFF_EMAIL_MAX_LENGTH,
  STAFF_EMAIL_PATTERN,
  charLength,
  normalizeStaffEmail,
} from "../src/schemas/staffUser";

// ── Comandos ───────────────────────────────────────────────────────────────

export type StaffRole = "admin" | "employee";

export type Command =
  | { kind: "crear"; email: string; displayName: string; role: StaffRole }
  | { kind: "resetear" | "desactivar" | "reactivar" | "cerrar-sesiones"; email: string }
  | { kind: "listar" }
  | { kind: "ayuda" };

export const USAGE = `Uso:
  npx tsx scripts/usuarios.ts crear --email <correo> --nombre "<nombre visible>" --rol admin|recepcion
  npx tsx scripts/usuarios.ts resetear|desactivar|reactivar|cerrar-sesiones --email <correo>
  npx tsx scripts/usuarios.ts listar
Variables: DATABASE_URL (obligatoria), SUPABASE_DB_CA_CERT (obligatoria salvo Postgres local).`;

const ROLE_ALIASES: Readonly<Record<string, StaffRole>> = { admin: "admin", employee: "employee", recepcion: "employee" };
const EMAIL_COMMANDS = new Set(["resetear", "desactivar", "reactivar", "cerrar-sesiones"]);

/**
 * Caracteres que no se ven o que reordenan el texto: control (ESC, DEL…),
 * formato (U+202E, ancho cero), separadores de línea/párrafo, privados y sin
 * asignar. Correo y nombre se imprimen en terminales y en la UI (§13.2-F): con
 * ellos un nombre podría verse como otro o mover el cursor de la terminal.
 */
const INVISIBLE = /[\p{C}\p{Zl}\p{Zp}]/u;

/** Reglas del CHECK de la tabla y de `staffUserRowSchema`, y además solo caracteres visibles. */
export function parseEmail(raw: string): string | null {
  const email = normalizeStaffEmail(raw);
  const length = charLength(email);
  if (length < 3 || length > STAFF_EMAIL_MAX_LENGTH || INVISIBLE.test(email)) return null;
  return STAFF_EMAIL_PATTERN.test(email) ? email : null;
}

/**
 * 1–80 puntos de código tras `trim()` (que también quita tabuladores y NBSP,
 * más de lo que exige el `btrim` de la tabla), solo caracteres visibles.
 */
export function parseDisplayName(raw: string): string | null {
  const name = raw.trim();
  const length = charLength(name);
  return length >= 1 && length <= 80 && !INVISIBLE.test(name) ? name : null;
}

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
  if (role === undefined) return { error: "--rol debe ser admin o recepcion." };
  return { kind, email, displayName, role };
}

// ── Contraseña temporal ────────────────────────────────────────────────────

/** Sin 0/O, 1/l/I: se dicta o se copia a mano. 56 símbolos. */
export const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
export const PASSWORD_SYMBOLS = 20;
const GROUP = 4;
/** Mayor múltiplo de 56 que cabe en un byte: los bytes ≥ 224 se descartan (sin sesgo de módulo). */
const BYTE_LIMIT = 256 - (256 % PASSWORD_ALPHABET.length);

/**
 * 20 símbolos aleatorios en grupos de 4 con guiones (`abcd-efgh-…`, 24
 * caracteres; los guiones son parte de la contraseña). ~116 bits. Cumple el
 * mínimo de 15 de §13.5 (pregunta 4) y el formulario de login.
 */
export function generateTemporaryPassword(random: (size: number) => Uint8Array = randomBytes): string {
  const symbols: string[] = [];
  while (symbols.length < PASSWORD_SYMBOLS) {
    for (const byte of random(32)) {
      if (byte < BYTE_LIMIT) symbols.push(PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length]);
      if (symbols.length === PASSWORD_SYMBOLS) break;
    }
  }
  const groups: string[] = [];
  for (let i = 0; i < symbols.length; i += GROUP) groups.push(symbols.slice(i, i + GROUP).join(""));
  return groups.join("-");
}

// ── Conexión ───────────────────────────────────────────────────────────────

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/**
 * pg aplica estos parámetros de la URL ENCIMA de la opción `ssl` del Pool
 * (`connection-parameters.js`: `Object.assign({}, config, parse(url))`):
 * `?sslmode=disable` o `?ssl=no-verify` apagarían la verificación, y `?host=`
 * cambia el servidor real sin cambiar el host que se lee aquí.
 */
const OVERRIDING_PARAMS = /^(host|hostaddr|ssl.*|uselibpqcompat)$/i;

/**
 * TLS verificado con el CA de Supabase (como `db.ts`); sin TLS solo contra un
 * Postgres local (`localhost`/loopback). Lanza si falta el CA para un host
 * remoto o si la URL podría cambiar el host o el TLS: nunca
 * `rejectUnauthorized: false`.
 */
export function sslFor(databaseUrl: string, ca: string | undefined): false | { rejectUnauthorized: true; ca: string } {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL no es una URL válida (postgresql://usuario:clave@host:puerto/bd).");
  }
  const overriding = [...url.searchParams.keys()].filter((k) => OVERRIDING_PARAMS.test(k));
  if (overriding.length > 0) {
    throw new Error(`Quite de DATABASE_URL: ${overriding.map((k) => `?${k}=`).join(", ")}. El TLS lo pone el script (con SUPABASE_DB_CA_CERT).`);
  }
  if (url.hostname === "") throw new Error("DATABASE_URL sin host: indíquelo en la URL (postgresql://usuario:clave@host:puerto/bd).");
  if (ca) return { rejectUnauthorized: true, ca };
  if (LOCAL_HOSTS.has(url.hostname)) return false;
  throw new Error(
    "Falta SUPABASE_DB_CA_CERT: la conexión a un host remoto se verifica siempre. Descárguelo en Supabase " +
      "(Project Settings → Database → SSL Configuration) y expórtelo: export SUPABASE_DB_CA_CERT=\"$(cat prod-ca-2021.crt)\"",
  );
}

// ── SQL ────────────────────────────────────────────────────────────────────

/** Un intento de emisión puede tener filas bloqueadas: se espera poco y se reintenta a mano. */
export const TX_SETUP_SQL = ["SET LOCAL lock_timeout = '5s'", "SET LOCAL statement_timeout = '15s'"] as const;

export const INSERT_STAFF_USER_SQL = `INSERT INTO staff_users (email, display_name, role, password_hash)
VALUES ($1, $2, $3, $4)
RETURNING id`;

/** El hash nuevo ya invalida el `sv` (§13.2-C); el epoch, por si 8.6 deja de incluir el hash. */
export const RESET_STAFF_PASSWORD_SQL = `UPDATE staff_users
SET password_hash = $2, must_change_password = true, session_epoch = session_epoch + 1
WHERE email = $1
RETURNING id, active`;

/** Todos los admins activos, en orden fijo: dos `desactivar` simultáneos se serializan aquí, sin interbloqueo. */
export const LOCK_ACTIVE_ADMINS_SQL = `SELECT id FROM staff_users
WHERE role = 'admin' AND active
ORDER BY id
FOR UPDATE`;

export const LOCK_STAFF_USER_SQL = `SELECT id, role, active FROM staff_users
WHERE email = $1
FOR UPDATE`;

export const DEACTIVATE_STAFF_USER_SQL = `UPDATE staff_users SET active = false, session_epoch = session_epoch + 1
WHERE id = $1`;

export const REACTIVATE_STAFF_USER_SQL = `UPDATE staff_users SET active = true
WHERE id = $1`;

export const REVOKE_STAFF_SESSIONS_SQL = `UPDATE staff_users SET session_epoch = session_epoch + 1
WHERE email = $1
RETURNING id`;

/** Lista explícita de columnas: `password_hash` no sale de la BD. */
export const LIST_STAFF_USERS_SQL = `SELECT email, display_name, role, active, must_change_password, last_login_at
FROM staff_users
ORDER BY active DESC, role, email`;

export const INSERT_STAFF_AUDIT_SQL = `INSERT INTO audit_events (event, outcome, actor_role, related_id, detail)
VALUES ($1, 'ok', 'system', $2, $3)`;

export type StaffAuditEventName =
  | "staff.user_created"
  | "staff.password_reset"
  | "staff.user_deactivated"
  | "staff.user_reactivated"
  | "staff.sessions_revoked";

/**
 * Parámetros de `INSERT_STAFF_AUDIT_SQL`: el id del afectado y, al crear, su
 * rol. Pasa por `sanitizeAuditEvent` (lista blanca de `auditEvent.ts`, §7.2-A1)
 * como toda escritura de auditoría; si lo rechazara, lanza y la transacción
 * entera se revierte. Nunca correo ni nombre.
 */
export function staffAuditParams(event: StaffAuditEventName, userId: string, role?: StaffRole): unknown[] {
  const clean = sanitizeAuditEvent({
    event, outcome: "ok", actor_role: "system", related_id: userId,
    detail: event === "staff.user_created" && role ? { role } : null,
  });
  if (clean === null || clean.related_id !== userId) throw new Error(`Evento de auditoría inválido: ${event}.`);
  return [clean.event, clean.related_id, clean.detail === null ? null : JSON.stringify(clean.detail)];
}

// ── Ejecución ──────────────────────────────────────────────────────────────

interface QueryResultLike {
  rows: Record<string, unknown>[];
  rowCount: number | null;
}
export interface DbClient {
  query(sql: string, params?: unknown[]): Promise<QueryResultLike>;
  release(destroy?: boolean): void;
}
export interface Db {
  connect(): Promise<DbClient>;
}
export interface Io {
  /** stdout: la contraseña temporal (su único print) y la tabla de `listar`. */
  out(text: string): void;
  /** stderr: todo lo demás. */
  err(text: string): void;
  /** ¿stdout es una terminal? */
  isTTY: boolean;
}
export interface Deps {
  db: Db;
  io: Io;
  hash(password: string): Promise<string>;
  newPassword(): string;
}

/** Comandos que imprimen una contraseña: solo con salida a terminal. */
export function printsPassword(command: Command): boolean {
  return command.kind === "crear" || command.kind === "resetear";
}

async function transaction<T>(db: Db, fn: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    for (const sql of TX_SETUP_SQL) await client.query(sql);
    const result = await fn(client);
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    client.release(true);
    throw err;
  }
}

function pgCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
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
    r.must_change_password ? "temporal" : "propia",
    formatDate(r.last_login_at),
  ]);
  const widths = header.map((h, i) => Math.max(charLength(h), ...lines.map((l) => charLength(l[i]))));
  const pad = (cols: string[]) => cols.map((c, i) => c + " ".repeat(widths[i] - charLength(c))).join("  ").trimEnd();
  return [pad(header), pad(widths.map((w) => "-".repeat(w))), ...lines.map(pad)].join("\n");
}

function passwordBlock(email: string, password: string): string {
  return (
    `\nContraseña temporal de ${email} (se muestra UNA sola vez, no se guarda en ningún lado):\n\n` +
    `    ${password}\n\n` +
    "Entréguela en persona (no por chat ni correo). Los guiones son parte de la contraseña.\n" +
    "En su primer ingreso la app le pedirá elegir una propia.\n"
  );
}

const APP_DELAY_NOTE = "La app lo verá en ≤ 60 s (caché por instancia).";

/**
 * Lo que se resuelve sin BD: la ayuda, y la negativa si el comando imprimiría
 * una contraseña y la salida no es una terminal. Devuelve el código de salida,
 * o `null` si hay que seguir.
 */
export function preflight(command: Command, io: Io): number | null {
  if (command.kind === "ayuda") {
    io.err(USAGE);
    return 0;
  }
  if (!printsPassword(command) || io.isTTY) return null;
  io.err(
    "La salida no es una terminal: la contraseña temporal quedaría guardada en un archivo o en otro programa.\n" +
      "Corra el comando directamente en la terminal, sin `>`, `|` ni `tee`. No se cambió nada.",
  );
  return 1;
}

/** Devuelve el código de salida: 0 hecho (o nada que hacer), 1 rechazado o error. */
export async function runCommand(command: Command, deps: Deps): Promise<number> {
  const { db, io } = deps;
  const early = preflight(command, io);
  if (early !== null) return early;
  if (command.kind === "ayuda") return 0; // ya respondida; estrecha el tipo

  switch (command.kind) {
    case "crear": {
      const password = deps.newPassword();
      const hash = await deps.hash(password);
      let id: string;
      try {
        id = await transaction(db, async (c) => {
          const res = await c.query(INSERT_STAFF_USER_SQL, [command.email, command.displayName, command.role, hash]);
          const newId = String(res.rows[0].id);
          await c.query(INSERT_STAFF_AUDIT_SQL, staffAuditParams("staff.user_created", newId, command.role));
          return newId;
        });
      } catch (err) {
        if (pgCode(err) === "23505") {
          io.err(`Ya existe un usuario con el correo ${command.email}. Para una contraseña nueva use \`resetear\`.`);
          return 1;
        }
        throw err;
      }
      io.err(`Usuario creado: ${command.email} (${command.role === "employee" ? "recepcion" : "admin"}), id ${id}.`);
      io.out(passwordBlock(command.email, password));
      return 0;
    }

    case "resetear": {
      const password = deps.newPassword();
      const hash = await deps.hash(password);
      const row = await transaction(db, async (c) => {
        const res = await c.query(RESET_STAFF_PASSWORD_SQL, [command.email, hash]);
        if (res.rows.length === 0) return null;
        const user = { id: String(res.rows[0].id), active: res.rows[0].active === true };
        await c.query(INSERT_STAFF_AUDIT_SQL, staffAuditParams("staff.password_reset", user.id));
        return user;
      });
      if (row === null) {
        io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
        return 1;
      }
      io.err(`Contraseña reseteada: ${command.email}. Sus sesiones abiertas quedan cerradas. ${APP_DELAY_NOTE}`);
      if (!row.active) io.err("OJO: el usuario sigue DESACTIVADO; no podrá entrar hasta `reactivar`.");
      io.out(passwordBlock(command.email, password));
      return 0;
    }

    case "desactivar": {
      const result = await transaction(db, async (c) => {
        const admins = await c.query(LOCK_ACTIVE_ADMINS_SQL);
        const res = await c.query(LOCK_STAFF_USER_SQL, [command.email]);
        if (res.rows.length === 0) return "not_found" as const;
        const user = res.rows[0];
        if (user.active !== true) return "already" as const;
        if (user.role === "admin" && admins.rows.length <= 1) return "last_admin" as const;
        await c.query(DEACTIVATE_STAFF_USER_SQL, [user.id]);
        await c.query(INSERT_STAFF_AUDIT_SQL, staffAuditParams("staff.user_deactivated", String(user.id)));
        return "done" as const;
      });
      if (result === "not_found") io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
      if (result === "already") io.err(`${command.email} ya estaba desactivado. No se cambió nada.`);
      if (result === "last_admin") {
        io.err(`${command.email} es el único admin activo: desactivarlo dejaría la app sin administración. Cree otro admin antes.`);
      }
      if (result === "done") io.err(`Desactivado: ${command.email}. Sus sesiones abiertas quedan cerradas. ${APP_DELAY_NOTE}`);
      return result === "done" || result === "already" ? 0 : 1;
    }

    case "reactivar": {
      const result = await transaction(db, async (c) => {
        const res = await c.query(LOCK_STAFF_USER_SQL, [command.email]);
        if (res.rows.length === 0) return "not_found" as const;
        if (res.rows[0].active === true) return "already" as const;
        await c.query(REACTIVATE_STAFF_USER_SQL, [res.rows[0].id]);
        await c.query(INSERT_STAFF_AUDIT_SQL, staffAuditParams("staff.user_reactivated", String(res.rows[0].id)));
        return "done" as const;
      });
      if (result === "not_found") io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
      if (result === "already") io.err(`${command.email} ya estaba activo. No se cambió nada.`);
      if (result === "done") {
        io.err(`Reactivado: ${command.email}. Entra con su contraseña de antes; si no la recuerda, use \`resetear\`. ${APP_DELAY_NOTE}`);
      }
      return result === "not_found" ? 1 : 0;
    }

    case "cerrar-sesiones": {
      const id = await transaction(db, async (c) => {
        const res = await c.query(REVOKE_STAFF_SESSIONS_SQL, [command.email]);
        if (res.rows.length === 0) return null;
        const userId = String(res.rows[0].id);
        await c.query(INSERT_STAFF_AUDIT_SQL, staffAuditParams("staff.sessions_revoked", userId));
        return userId;
      });
      if (id === null) {
        io.err(`No existe un usuario con el correo ${command.email}. No se cambió nada.`);
        return 1;
      }
      io.err(`Sesiones cerradas: ${command.email} tendrá que volver a entrar en todos sus equipos. ${APP_DELAY_NOTE}`);
      return 0;
    }

    case "listar": {
      const rows = await transaction(db, async (c) => (await c.query(LIST_STAFF_USERS_SQL)).rows);
      io.out(formatUserList(rows));
      return 0;
    }
  }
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
    isTTY: process.stdout.isTTY === true,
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
    process.exitCode = await runCommand(command, { db: pool, io, hash: hashPassword, newPassword: () => generateTemporaryPassword() });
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
