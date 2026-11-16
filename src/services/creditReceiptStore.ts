import { getPool } from "@/services/db";
import type { ReceiptConfirmRow } from "@/mappers/creditReceipt";

/**
 * P4/A2 «Recibo hecho» — one statement: lock the row, mark it only if it is a
 * credit invoice not yet marked, and return the mode with the mark before and
 * after. `undefined` = no such row. The first mark (date and person) is never
 * overwritten. Database errors throw: the route answers 503.
 * Needs `docs/sql/SQL_P4_recibo_abono.sql`.
 */
export const CONFIRM_RECEIPT_SQL = `WITH target AS (
  SELECT invoice_id, payment_mode, receipt_confirmed_at FROM invoices WHERE invoice_id = $1 FOR UPDATE
), marked AS (
  UPDATE invoices i SET receipt_confirmed_at = now(), receipt_confirmed_by = $2
    FROM target t
   WHERE i.invoice_id = t.invoice_id AND t.payment_mode = 'credito' AND t.receipt_confirmed_at IS NULL
  RETURNING i.receipt_confirmed_at
)
SELECT t.payment_mode, t.receipt_confirmed_at AS before, (SELECT receipt_confirmed_at FROM marked) AS after FROM target t`;

export const CONFIRM_RECEIPT_TIMEOUT_MS = 5_000;

export async function confirmCreditReceipt(invoiceId: string, userId: string): Promise<ReceiptConfirmRow | undefined> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = ${CONFIRM_RECEIPT_TIMEOUT_MS}`);
    const { rows } = await client.query<ReceiptConfirmRow>(CONFIRM_RECEIPT_SQL, [invoiceId, userId]);
    await client.query("COMMIT");
    return rows[0];
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
