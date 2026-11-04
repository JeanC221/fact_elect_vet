import { Pool, type PoolClient } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { overridingDatabaseUrlParams, overridingParamsMessage } from "@/mappers/databaseUrl";

/**
 * Shared Postgres connection pool (Supabase, transaction-mode pooler on :6543).
 * One pool per server process — Next.js route handlers on Vercel serverless
 * reuse the module-level singleton across invocations within the same warm
 * lambda, avoiding a new pool (and new connections) per request.
 *
 * DATABASE_URL is required in every environment (local .env.local, Vercel env
 * vars). There is no fallback: a missing connection string must fail loudly
 * at startup, not silently no-op like the old Blob fallbacks did.
 */

declare global {
  // eslint-disable-next-line no-var
  var __pgPool: Pool | undefined;
}

/**
 * Idle connections are closed after 5 s. pg-pool's default is 10 s
 * (node_modules/pg-pool/index.js: `idleTimeoutMillis = 10000`). attachDatabasePool
 * keeps the Fluid compute instance alive for the pool's idleTimeoutMillis after
 * each client release so idle sockets are closed before the instance is frozen
 * (https://github.com/vercel/vercel/blob/main/packages/functions/docs/index/functions/attachDatabasePool.md);
 * a shorter value reduces that extra keep-alive. Project choice, not a vendor-recommended number.
 */
export const POOL_IDLE_TIMEOUT_MS = 5_000;

/**
 * Max wait to obtain a client/establish a connection. pg-pool's default is 0
 * (no timeout: a saturated pool or unreachable DB waits forever and burns the
 * 280 s request budget, see REQUEST_BUDGET_MS). 10 s is a project choice: well
 * under the budget, generous for a pooler connect + TLS handshake.
 */
export const POOL_CONNECTION_TIMEOUT_MS = 10_000;

export function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL no está configurada. Defínela en .env.local (desarrollo) o en las variables de entorno de Vercel (producción).",
    );
  }
  // Supabase's pooler presents a certificate chain that Node's default trust
  // store does NOT recognize in serverless runtimes (confirmed in production:
  // `Error: self-signed certificate in certificate chain` from pg-pool with
  // plain `ssl: true`). This is a widely-reported Supabase+serverless issue,
  // not a MITM condition — see https://supabase.com/docs/guides/platform/ssl-enforcement.
  // The correct fix is supplying Supabase's own CA root explicitly (verified
  // TLS, not disabled verification): Supabase dashboard → Project Settings →
  // Database → SSL Configuration → Download Certificate Authority (CA)
  // certificate. Paste its full contents (including the BEGIN/END lines) into
  // the SUPABASE_DB_CA_CERT environment variable in Vercel.
  //
  // Do NOT set `rejectUnauthorized: false` — that disables certificate
  // verification entirely and exposes the connection to MITM interception.
  // F-04 — the URL must not carry parameters that pg would apply OVER `ssl` below.
  const overriding = overridingDatabaseUrlParams(connectionString);
  if (overriding.length > 0) throw new Error(overridingParamsMessage(overriding, "la app"));
  const caCert = process.env.SUPABASE_DB_CA_CERT;
  if (!caCert) {
    throw new Error(
      "SUPABASE_DB_CA_CERT no está configurada. Descarga el certificado CA desde Supabase " +
        "(Project Settings → Database → SSL Configuration → Download Certificate Authority (CA) certificate) " +
        "y pega su contenido completo (incluyendo las líneas BEGIN/END) en esa variable de entorno.",
    );
  }
  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: true, ca: caCert },
    max: 5,
    idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: POOL_CONNECTION_TIMEOUT_MS,
  });
  // Must be called right after creating the pool (per @vercel/functions docs).
  attachDatabasePool(pool);
  return pool;
}

/** A pool or a client inside an open transaction (task 4.2). */
export type Queryable = Pick<PoolClient, "query">;

/** Reuse the pool across hot invocations; create once per cold start. */
export function getPool(): Pool {
  if (!globalThis.__pgPool) {
    globalThis.__pgPool = createPool();
  }
  return globalThis.__pgPool;
}

/** Thrown when a version-checked write loses a race to a concurrent writer (optimistic concurrency conflict). */
export class VersionConflictError extends Error {
  constructor(message = "version_conflict") {
    super(message);
    this.name = "VersionConflictError";
  }
}