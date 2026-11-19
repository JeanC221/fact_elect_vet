import { getPool } from "@/services/db";
import { credentialsConfigSchema, environmentModeSchema, type CredentialsConfig, type EnvironmentMode } from "@/mappers/credentials";

/**
 * `credentials_config` (row id = 1) — the emission mode the account is
 * configured for, read by the `stamp.send` guard of `POST /api/invoices`
 * (task 10.14). Same rules as `GET /api/emission-mode` (which still has its
 * own copy of this read), so the drawer's gate and the guard agree:
 *
 * - No row → `absent`: nobody has configured the account, which genuinely is
 *   sandbox (see the DECISION note in `emission-mode/route.ts`).
 * - A row that fails the schema → `corrupt`: an unknown, never sandbox.
 * - A query failure throws: the caller decides the status (503).
 */
export type StoredCredentialsConfig =
  | { kind: "absent" }
  | { kind: "ok"; config: CredentialsConfig }
  | { kind: "corrupt"; detail: string };

interface CredentialsConfigRow {
  mode: string;
  configured: unknown;
  updated_at: Date;
}

export async function readCredentialsConfig(): Promise<StoredCredentialsConfig> {
  const result = await getPool().query<CredentialsConfigRow>(
    "SELECT mode, configured, updated_at FROM credentials_config WHERE id = 1",
  );
  if (result.rowCount === 0) return { kind: "absent" };
  const row = result.rows[0];
  const parsed = credentialsConfigSchema.safeParse({
    mode: row.mode,
    configured: row.configured,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : row.updated_at,
  });
  if (!parsed.success) {
    return { kind: "corrupt", detail: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ") };
  }
  return { kind: "ok", config: parsed.data };
}

/** The configured mode; `null` when the stored row is corrupt. */
export function storedEmissionMode(stored: StoredCredentialsConfig): EnvironmentMode | null {
  if (stored.kind === "absent") return "sandbox";
  return stored.kind === "ok" ? stored.config.mode : null;
}

/**
 * Plan PC · PC4 (H-2) — the PUT's write. `conflict`: the stored mode is not the
 * one the admin saw (`current`: what is stored, `null` = no row). `corrupt`: the
 * locked row's mode is outside the enum. Both roll back: nothing is written.
 */
export class EmissionModeWriteError extends Error {
  constructor(readonly code: "conflict" | "corrupt", readonly current: EnvironmentMode | null = null) {
    super(code === "conflict" ? "El modo de emisión guardado no es el que se esperaba." : "El modo de emisión guardado no es válido.");
    this.name = "EmissionModeWriteError";
  }
}

export interface EmissionModeWrite {
  mode: EnvironmentMode;
  configured: CredentialsConfig["configured"];
  /** The mode the admin's screen showed (`null` = no row). */
  expected: EnvironmentMode | null;
}

const RETURNING = "RETURNING mode, configured, updated_at";
const SERVER_CLOCK = "date_trunc('milliseconds', now())";

function toConfig(row: CredentialsConfigRow): CredentialsConfig {
  return credentialsConfigSchema.parse({ mode: row.mode, configured: row.configured, updatedAt: row.updated_at.toISOString() });
}

/**
 * Compare-then-write in one transaction. `INSERT … ON CONFLICT DO NOTHING`
 * settles the first save (two at once: the second waits on the key, then finds
 * the row); otherwise `SELECT … FOR UPDATE` holds the row while the stored mode
 * is compared, so two tabs that saw the same mode cannot both win.
 * `updated_at` is the server's clock. Any error discards the connection.
 */
export async function writeEmissionMode({ mode, configured, expected }: EmissionModeWrite): Promise<{ config: CredentialsConfig; previousMode: EnvironmentMode | null }> {
  const client = await getPool().connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const params = [mode, JSON.stringify(configured)];
    const inserted = await client.query<CredentialsConfigRow>(
      `INSERT INTO credentials_config (id, mode, configured, updated_at) VALUES (1, $1, $2, ${SERVER_CLOCK})
       ON CONFLICT (id) DO NOTHING ${RETURNING}`,
      params,
    );
    let previousMode: EnvironmentMode | null = null;
    let row: CredentialsConfigRow;
    if (inserted.rowCount === 1) {
      if (expected !== null) throw new EmissionModeWriteError("conflict", null);
      row = inserted.rows[0];
    } else {
      const locked = await client.query<{ mode: string }>("SELECT mode FROM credentials_config WHERE id = 1 FOR UPDATE");
      if (locked.rowCount === 0) throw new EmissionModeWriteError("conflict", null); // deleted between the two statements
      const stored = environmentModeSchema.safeParse(locked.rows[0].mode);
      if (!stored.success) throw new EmissionModeWriteError("corrupt");
      if (stored.data !== expected) throw new EmissionModeWriteError("conflict", stored.data);
      previousMode = stored.data;
      row = (await client.query<CredentialsConfigRow>(
        `UPDATE credentials_config SET mode = $1, configured = $2, updated_at = ${SERVER_CLOCK} WHERE id = 1 ${RETURNING}`,
        params,
      )).rows[0];
    }
    const config = toConfig(row);
    await client.query("COMMIT");
    return { config, previousMode };
  } catch (err) {
    broken = !(await client.query("ROLLBACK").then(() => true, () => false));
    throw err;
  } finally {
    client.release(broken || undefined);
  }
}
