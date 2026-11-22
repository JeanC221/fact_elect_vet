import { describe, expect, it } from "vitest";
import { parseCsv } from "../../scripts/medir-correo-tercero";

describe("medir-correo-tercero — CSV del SQL Editor de Supabase", () => {
  it("lee las columnas por nombre, con BOM y CRLF", () => {
    const csv = "﻿invoice_id,invoice_number,emitted_at,email\r\nabc-1,FV-1-10,2026-11-20 10:00:00+00,a@b.co\r\nabc-2,FV-1-11,2026-11-20 11:00:00+00,\r\n";
    expect(parseCsv(csv)).toEqual([
      { invoice_id: "abc-1", invoice_number: "FV-1-10", emitted_at: "2026-11-20 10:00:00+00", email: "a@b.co" },
      { invoice_id: "abc-2", invoice_number: "FV-1-11", emitted_at: "2026-11-20 11:00:00+00", email: "" },
    ]);
  });

  it("respeta comas y comillas dobles dentro de un campo entre comillas", () => {
    expect(parseCsv('a,b\n"x, y","di ""hola"""\n')).toEqual([{ a: "x, y", b: 'di "hola"' }]);
  });

  it("sin filas devuelve una lista vacía", () => {
    expect(parseCsv("")).toEqual([]);
  });
});
