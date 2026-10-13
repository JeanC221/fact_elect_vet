import { NextResponse } from "next/server";

/** Task 13.11 — the 503 of every history read (list, DIAN view, single row): never an empty 200 that reads as "no invoices". */
export function historyDatabaseUnavailable(): NextResponse {
  return NextResponse.json(
    { error: { code: "database_unavailable", message: "No se pudo leer el historial: la base de datos no respondió. Reintente." } },
    { status: 503 },
  );
}
