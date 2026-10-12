import { getPool } from "@/services/db";
import { credentialsConfigSchema, type CredentialsConfig, type EnvironmentMode } from "@/mappers/credentials";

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
