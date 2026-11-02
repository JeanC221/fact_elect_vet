import { getPool, type Queryable } from "@/services/db";
import { serverCatalogSchema, type ServerCatalog, type SiigoCatalog } from "@/mappers/siigoCatalogSnapshot";

/**
 * C-12 — `siigo_catalog` (row id = 1, `docs/sql/SQL_C12_catalogo_siigo.sql`): the
 * last catalog an admin synced from Siigo. Seeded by the script and only ever
 * UPDATEd here, so a missing row means the script was not run and every caller
 * answers 503 instead of "nobody synced yet" (that is `version: 0`).
 */
export type SiigoCatalogStoreErrorCode = "row_missing" | "corrupt" | "query_failed";

export class SiigoCatalogStoreError extends Error {
  constructor(readonly code: SiigoCatalogStoreErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SiigoCatalogStoreError";
  }
}

const ROW_MISSING = "Falta la fila de siigo_catalog: corra docs/sql/SQL_C12_catalogo_siigo.sql en Supabase.";

interface CatalogRow {
  version: number;
  products: unknown;
  payment_types: unknown;
  document_types: unknown;
  sellers: unknown;
  synced_at: Date | null;
}

const rowToCatalog = (row: CatalogRow): ServerCatalog => {
  const parsed = serverCatalogSchema.safeParse({
    version: row.version,
    syncedAt: row.synced_at ? row.synced_at.toISOString() : null,
    products: row.products,
    paymentTypes: row.payment_types,
    documentTypes: row.document_types,
    sellers: row.sellers,
  });
  if (!parsed.success) throw new SiigoCatalogStoreError("corrupt", "El catálogo guardado en el servidor no tiene el formato esperado.");
  return parsed.data;
};

function wrap(err: unknown): SiigoCatalogStoreError {
  if (err instanceof SiigoCatalogStoreError) return err;
  return new SiigoCatalogStoreError("query_failed", "No se pudo leer o guardar el catálogo de Siigo.", { cause: err });
}

/** Cheap read (no JSON columns) so a poll that already has this version never moves the catalog out of the database. */
export async function readCatalogVersion(q: Queryable = getPool()): Promise<number> {
  try {
    const result = await q.query<{ version: number }>("SELECT version FROM siigo_catalog WHERE id = 1");
    if (result.rowCount === 0) throw new SiigoCatalogStoreError("row_missing", ROW_MISSING);
    return result.rows[0].version;
  } catch (err) {
    throw wrap(err);
  }
}

export async function readCatalog(q: Queryable = getPool()): Promise<ServerCatalog> {
  try {
    const result = await q.query<CatalogRow>(
      "SELECT version, products, payment_types, document_types, sellers, synced_at FROM siigo_catalog WHERE id = 1",
    );
    if (result.rowCount === 0) throw new SiigoCatalogStoreError("row_missing", ROW_MISSING);
    return rowToCatalog(result.rows[0]);
  } catch (err) {
    throw wrap(err);
  }
}

/**
 * Replaces the stored catalog and bumps `version` in the same statement, so two
 * admins syncing at once each get their own version and the last write is the
 * one that stays. No optimistic check on purpose: both read the same Siigo.
 * Returns the catalog it was given with the version and date the row now has.
 */
export async function writeCatalog(catalog: SiigoCatalog, staffUserId: string, q: Queryable = getPool()): Promise<ServerCatalog> {
  try {
    const result = await q.query<Pick<CatalogRow, "version" | "synced_at">>(
      `UPDATE siigo_catalog
       SET products = $1::jsonb, payment_types = $2::jsonb, document_types = $3::jsonb, sellers = $4::jsonb,
           version = version + 1, synced_at = now(), synced_by = $5
       WHERE id = 1
       RETURNING version, synced_at`,
      [
        JSON.stringify(catalog.products),
        JSON.stringify(catalog.paymentTypes),
        JSON.stringify(catalog.documentTypes),
        JSON.stringify(catalog.sellers),
        staffUserId,
      ],
    );
    if (result.rowCount === 0) throw new SiigoCatalogStoreError("row_missing", ROW_MISSING);
    // Built from what was just written, not re-read and re-validated: after the UPDATE the catalog IS saved, and a
    // failure here would tell the admin «no se guardó» about a version other PCs are already serving.
    const { version, synced_at } = result.rows[0];
    return { ...catalog, version, syncedAt: synced_at ? synced_at.toISOString() : null };
  } catch (err) {
    throw wrap(err);
  }
}
