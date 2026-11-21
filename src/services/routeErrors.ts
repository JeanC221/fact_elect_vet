import { NextResponse } from "next/server";
import { ProvetApiError } from "./provetApi";
import { ProvetAuthError } from "./provetAuth";
import { DocumentKeyError } from "@/mappers/documentKey";

/**
 * Audit 2026-11-04 (F-02) — the answer of a failure the route did not classify
 * (database, a bug). The raw error goes to the server log only: its text is
 * English and may name tables, constraints or hosts (`pg`), so the body carries
 * the route's own Spanish `message` (`.claude/CLAUDE.md` «Errors in the UI»).
 */
export function opaqueError(label: string, err: unknown, status: number, code: string, message: string): NextResponse {
  console.error(`[${label}]`, err);
  return NextResponse.json({ error: { code, message } }, { status });
}

const PROVET_UNEXPECTED = "Error inesperado al consultar Provet. Reintente; si persiste, avise al área que corresponde.";

/**
 * The message of a failed Provet read: the Spanish text this app wrote for a
 * `ProvetApiError`/`ProvetAuthError`; anything else (a bug in a mapper, a
 * `TypeError`) is logged and replaced with a Spanish text. A `DocumentKeyError` (V2.2: Provet data that
 * has no single row key, e.g. two Finalized invoices for one consultation) keeps its Spanish text, which
 * names what to fix in Provet, and is logged too.
 */
export function provetFailureMessage(label: string, err: unknown): string {
  if (err instanceof ProvetApiError || err instanceof ProvetAuthError) return err.message;
  if (err instanceof DocumentKeyError) {
    console.error(`[${label}] datos de Provet sin clave de fila:`, err);
    return err.message;
  }
  console.error(`[${label}] fallo inesperado al leer Provet:`, err);
  return PROVET_UNEXPECTED;
}
