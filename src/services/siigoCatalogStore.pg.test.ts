import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";
import { ensureSupabaseRoles, siigoCatalogScript } from "@/test/pgRouteHarness";

/**
 * C-12 — `siigoCatalogStore` against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run siigoCatalogStore.pg`); skipped
 * otherwise. Runs the REAL `docs/sql/SQL_C12_catalogo_siigo.sql` (its transaction,
 * with `public.` pointed at a throwaway schema), so the single-row table, its
 * seed, its CHECKs, RLS and the store are proven together.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tc12_siigo_catalog";
const pool = url ? new Pool({ connectionString: url, max: 10, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const { readCatalog, readCatalogVersion, writeCatalog, SiigoCatalogStoreError } = await import("./siigoCatalogStore");

const JEAN = "00000000-0000-4000-8000-00000000000b";
const CATALOG = {
  products: [{ id: "P1", code: "SRV-1", name: "Consulta", tax_classification: "Taxed", taxes: [{ id: 18, percentage: 19 }], prices: [{ price_list: [{ value: 50000 }] }] }],
  paymentTypes: [{ id: 10948, name: "Efectivo", type: "cash", active: true, due_date: false }],
  documentTypes: [{ id: 26562, code: "FV-1", name: "Factura de venta", type: "FV", active: true }],
  sellers: [{ id: 10929, first_name: "Ana", last_name: "Gómez", active: true }],
};

describe.skipIf(!url)("siigo_catalog on Postgres (C-12)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await ensureSupabaseRoles(pool!);
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await pool!.query(`CREATE TABLE ${SCHEMA}.staff_users (id uuid PRIMARY KEY, display_name text NOT NULL)`);
    await pool!.query(`INSERT INTO ${SCHEMA}.staff_users VALUES ($1, 'Jean')`, [JEAN]);
    await pool!.query(siigoCatalogScript(SCHEMA));
  });

  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("the script seeds exactly one row: version 0, never synced, four empty lists", async () => {
    expect(await readCatalog()).toEqual({ version: 0, syncedAt: null, products: [], paymentTypes: [], documentTypes: [], sellers: [] });
    expect(await readCatalogVersion()).toBe(0);
  });

  it("running the script again keeps a catalog that was already synced", async () => {
    await writeCatalog(CATALOG, JEAN);
    await pool!.query(siigoCatalogScript(SCHEMA));
    expect((await readCatalog()).version).toBe(1);
    await pool!.query(`UPDATE ${SCHEMA}.siigo_catalog SET version = 0, products = '[]', payment_types = '[]', document_types = '[]', sellers = '[]', synced_at = NULL, synced_by = NULL`);
  });

  it("a second row, a non-array list and a negative version are impossible", async () => {
    await expect(pool!.query("INSERT INTO siigo_catalog (id) VALUES (2)")).rejects.toMatchObject({ code: "23514" });
    await expect(pool!.query("INSERT INTO siigo_catalog (id) VALUES (1)")).rejects.toMatchObject({ code: "23505" });
    await expect(pool!.query(`UPDATE siigo_catalog SET products = '{}'::jsonb`)).rejects.toMatchObject({ code: "23514" });
    await expect(pool!.query(`UPDATE siigo_catalog SET version = -1`)).rejects.toMatchObject({ code: "23514" });
  });

  it("RLS is on and the API roles have no privilege", async () => {
    const rls = await pool!.query(`SELECT relrowsecurity FROM pg_class WHERE oid = '${SCHEMA}.siigo_catalog'::regclass`);
    expect(rls.rows[0].relrowsecurity).toBe(true);
    const grants = await pool!.query(
      `SELECT grantee FROM information_schema.role_table_grants WHERE table_schema = $1 AND table_name = 'siigo_catalog' AND grantee IN ('anon','authenticated')`,
      [SCHEMA],
    );
    expect(grants.rows).toEqual([]);
  });

  it("writeCatalog stores the catalog, bumps the version and returns what was read back", async () => {
    const first = await writeCatalog(CATALOG, JEAN);
    expect(first).toMatchObject({ version: 1, ...CATALOG });
    expect(first.syncedAt).toEqual(expect.any(String));
    expect(await readCatalog()).toEqual(first);
    const second = await writeCatalog({ ...CATALOG, products: [] }, JEAN);
    expect(second.version).toBe(2);
    expect(await readCatalogVersion()).toBe(2);
    const { rows } = await pool!.query("SELECT synced_by FROM siigo_catalog");
    expect(rows[0].synced_by).toBe(JEAN);
  });

  it("two syncs at once each get their own version; the last write is the one stored", async () => {
    const before = await readCatalogVersion();
    const [a, b] = await Promise.all([
      writeCatalog({ ...CATALOG, sellers: [] }, JEAN),
      writeCatalog({ ...CATALOG, paymentTypes: [] }, JEAN),
    ]);
    expect([a.version, b.version].sort()).toEqual([before + 1, before + 2]);
    expect((await readCatalog()).version).toBe(before + 2);
  });

  it("a stored catalog that no longer matches the schema is `corrupt`, not an empty catalog", async () => {
    await pool!.query(`UPDATE siigo_catalog SET products = '[{"id": 5}]'::jsonb`);
    await expect(readCatalog()).rejects.toMatchObject({ code: "corrupt" });
    await expect(readCatalog()).rejects.toBeInstanceOf(SiigoCatalogStoreError);
  });

  it("a deleted row is `row_missing` (the script was not run), never «nobody synced»", async () => {
    await pool!.query("DELETE FROM siigo_catalog");
    await expect(readCatalogVersion()).rejects.toMatchObject({ code: "row_missing" });
    await expect(readCatalog()).rejects.toMatchObject({ code: "row_missing" });
    await expect(writeCatalog(CATALOG, JEAN)).rejects.toMatchObject({ code: "row_missing" });
  });
});
