import { describe, expect, it } from "vitest";
import { overridingDatabaseUrlParams } from "./databaseUrl";

/**
 * Audit 2026-11-04 (F-04) — pg 8 applies the URL's own parameters ON TOP of the
 * Pool's `ssl` option (`connection-parameters.js`: `Object.assign({}, config,
 * parse(url))`): `?sslmode=no-verify` silently drops certificate verification,
 * `?sslmode=require` drops the CA, `?host=` changes the real server.
 */
describe("overridingDatabaseUrlParams", () => {
  it("a plain Supabase pooler URL has none", () => {
    expect(overridingDatabaseUrlParams("postgresql://u:p%40ss@aws-0-us-east-2.pooler.supabase.com:6543/postgres")).toEqual([]);
    expect(overridingDatabaseUrlParams("postgres://u:p@h:6543/db?application_name=fact&options=-c%20x")).toEqual([]);
  });

  it.each([
    ["sslmode=no-verify", "sslmode"],
    ["sslmode=require", "sslmode"],
    ["SSLMODE=disable", "SSLMODE"],
    ["ssl=false", "ssl"],
    ["sslrootcert=/x.crt", "sslrootcert"],
    ["sslcert=/c&sslkey=/k", "sslcert"],
    ["uselibpqcompat=true", "uselibpqcompat"],
    ["host=10.0.0.1", "host"],
    ["hostaddr=10.0.0.1", "hostaddr"],
  ])("?%s is reported (%s)", (query, key) => {
    expect(overridingDatabaseUrlParams(`postgresql://u:p@h:6543/db?${query}`)).toContain(key);
  });

  it("an unparseable URL throws in Spanish, without echoing it (it carries the password)", () => {
    expect(() => overridingDatabaseUrlParams("not a url secret123")).toThrow(/DATABASE_URL no es una URL válida/);
    expect(() => overridingDatabaseUrlParams("not a url secret123")).not.toThrow(/secret123/);
  });
});
