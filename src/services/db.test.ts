import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const poolCtor = vi.fn();
vi.mock("pg", () => ({
  Pool: class {
    constructor(opts: unknown) {
      poolCtor(opts);
    }
  },
}));
const attachDatabasePool = vi.fn();
vi.mock("@vercel/functions", () => ({ attachDatabasePool }));

const { createPool, POOL_IDLE_TIMEOUT_MS, POOL_CONNECTION_TIMEOUT_MS } = await import("./db");

describe("createPool", () => {
  beforeEach(() => {
    process.env.DATABASE_URL = "postgres://u:p@h:6543/db";
    process.env.SUPABASE_DB_CA_CERT = "CERT";
  });
  afterEach(() => {
    poolCtor.mockReset();
    attachDatabasePool.mockReset();
    delete process.env.DATABASE_URL;
    delete process.env.SUPABASE_DB_CA_CERT;
  });

  it("passes the expected options", () => {
    createPool();
    expect(poolCtor).toHaveBeenCalledWith({
      connectionString: "postgres://u:p@h:6543/db",
      ssl: { rejectUnauthorized: true, ca: "CERT" },
      max: 5,
      idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
      connectionTimeoutMillis: POOL_CONNECTION_TIMEOUT_MS,
    });
  });

  it("attaches the created pool to Fluid compute lifecycle", () => {
    const pool = createPool();
    expect(attachDatabasePool).toHaveBeenCalledTimes(1);
    expect(attachDatabasePool).toHaveBeenCalledWith(pool);
  });

  it("F-04 — a DATABASE_URL whose parameters would override the verified TLS is refused before any Pool exists", () => {
    for (const query of ["sslmode=no-verify", "sslmode=require", "ssl=false", "host=10.0.0.9"]) {
      process.env.DATABASE_URL = `postgres://u:p@h:6543/db?${query}`;
      expect(() => createPool(), query).toThrow(/Quite de DATABASE_URL/);
    }
    expect(poolCtor).not.toHaveBeenCalled();
    expect(attachDatabasePool).not.toHaveBeenCalled();
  });

  it("does not attach when config is missing", () => {
    delete process.env.SUPABASE_DB_CA_CERT;
    expect(() => createPool()).toThrow(/SUPABASE_DB_CA_CERT/);
    expect(attachDatabasePool).not.toHaveBeenCalled();
  });
});
