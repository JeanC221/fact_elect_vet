import { getPool } from "@/services/db";
import type { MarkRow } from "@/mappers/creditNoteOutsideMark";

/**
 * «Ya la hice en Siigo» — reads and writes on `credit_note_outside_marks` (`docs/sql/SQL_NC_hechas_en_siigo.sql`).
 * Nothing is written to Provet or Siigo. Who marked it comes from the session, never the body; the time is `now()`.
 * Each write is one short statement under `statement_timeout`, so a slow database never holds a pool connection the
 * fiscal routes need.
 */
export const OUTSIDE_MARK_TIMEOUT_MS = 5_000;

/** Ids of every marked credit note. A failure throws: the queue must never read an unreadable table as «no marks». */
export async function listOutsideMarkedIds(): Promise<string[]> {
  const { rows } = await getPool().query<{ provet_credit_note_id: string }>("SELECT provet_credit_note_id FROM credit_note_outside_marks");
  return rows.map((r) => r.provet_credit_note_id);
}

/** An existing mark is never rewritten: the first person and time are kept (idempotent). */
const MARK_SQL = `INSERT INTO credit_note_outside_marks (provet_credit_note_id, marked_by, siigo_number) VALUES ($1, $2::uuid, $3)
ON CONFLICT (provet_credit_note_id) DO NOTHING RETURNING provet_credit_note_id`;
const READ_SQL = `SELECT m.marked_at, u.display_name AS marked_name FROM credit_note_outside_marks m
LEFT JOIN staff_users u ON u.id = m.marked_by WHERE m.provet_credit_note_id = $1`;

async function inTransaction<T>(work: (q: (sql: string, params: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = ${OUTSIDE_MARK_TIMEOUT_MS}`);
    const result = await work((sql, params) => client.query(sql, params));
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function markCreditNoteOutside(id: string, userId: string, siigoNumber: string | null): Promise<MarkRow | undefined> {
  return inTransaction(async (q) => {
    const written = await q(MARK_SQL, [id, userId, siigoNumber]);
    const row = (await q(READ_SQL, [id])).rows[0] as { marked_at: Date; marked_name: string | null } | undefined;
    return row ? { marked_at: row.marked_at, marked_name: row.marked_name, fresh: (written.rowCount ?? 0) > 0 } : undefined;
  });
}

/** `true` when a mark was deleted. */
export async function unmarkCreditNoteOutside(id: string): Promise<boolean> {
  return inTransaction(async (q) => ((await q("DELETE FROM credit_note_outside_marks WHERE provet_credit_note_id = $1", [id])).rowCount ?? 0) > 0);
}
