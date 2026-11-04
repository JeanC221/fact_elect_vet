/**
 * Audit 2026-11-04 (F-04) — parameters of a Postgres URL that pg applies ON TOP
 * of the Pool's own options (`pg/lib/connection-parameters.js`:
 * `Object.assign({}, config, parse(connectionString))`): `ssl*` replaces the
 * verified TLS (`?sslmode=no-verify` turns verification off without a word;
 * `require`/`verify-*` drop the CA), `uselibpqcompat` changes how `sslmode` is
 * read, and `host`/`hostaddr` change the real server. Shared by the app's pool
 * (`services/db.ts`) and `scripts/usuarios.ts`, which refused them first.
 */
const OVERRIDING_PARAMS = /^(host|hostaddr|ssl.*|uselibpqcompat)$/i;

/** The overriding parameter names of `databaseUrl` (empty = safe). Throws on an unparseable URL, never echoing it. */
export function overridingDatabaseUrlParams(databaseUrl: string): string[] {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL no es una URL válida (postgresql://usuario:clave@host:puerto/bd).");
  }
  return [...new Set(url.searchParams.keys())].filter((k) => OVERRIDING_PARAMS.test(k));
}

/** The refusal both callers raise: names the parameters, never their values. */
export function overridingParamsMessage(params: readonly string[], tlsOwner: string): string {
  return `Quite de DATABASE_URL: ${params.map((k) => `?${k}=`).join(", ")}. El TLS lo pone ${tlsOwner} (con SUPABASE_DB_CA_CERT).`;
}
