/**
 * Task 5.4 — the ONE statement of the queue cross (`readQueueState` in
 * `queueStateStore.ts`, which re-exports it). Read-only; `$1` = the row keys
 * (`text[]`), `$2` = the caller's `X-Device-Id` (may be NULL), `$3` = the
 * session's person (uuid or NULL). Kept in its own file so the store stays
 * under its size budget (Plan V · V3.2).
 *
 * `editing_by` and `editing_user_id` never leave the server: only `mine`, PC6's `*_same_user` (both compared in SQL;
 * `$3` = the session's person, NULL ⇒ false) and the OTHER person's `display_name` do — never an id or an email.
 * `$2` may be NULL (a GET without `X-Device-Id`) → `mine` is false, never NULL.
 * An expired lock is filtered here and 5.3 checks `until` again against `serverNow`.
 * M.6a — `attempt_name`: `display_name` of whoever started the claim's attempt (`attempt_by`, T8);
 * NULL for a shared login, the system or a pre-T8 claim. A name only.
 * F.2b — `has_settings` / `billing_start_at`: the billing cutoff (`app_settings`, F.1), in the
 * same statement (same snapshot and bound). A missing row (`docs/sql/SQL_F_fecha_corte.sql` not run) is `has_settings = false`, never «no cutoff».
 * Plan V · V3.2 — `dismissed_at` / `dismissed_name`: the ACTIVE dismissal of the row
 * (`queue_dismissals`, `docs/sql/SQL_V_descartes.sql`; restored ⇒ not joined) and the
 * dismisser's `display_name` — never `dismissed_by`. Only an 11-digit invoice key can
 * match (the table's CHECK); `consulta-…`/`borrador-…` rows are never dismissed. A
 * missing table fails the whole cross (`query_failed` ⇒ `unavailable`), never «not dismissed».
 */
export const QUEUE_STATE_SQL = `SELECT q.id,
       now() AS server_now,
       c.consultation_id IS NOT NULL AS has_claim,
       c.status, c.invoice_id, c.last_error, c.attempt_started_at, a.display_name AS attempt_name,
       COALESCE(c.attempt_by = $3::uuid, false) AS attempt_same_user, COALESCE(l.editing_user_id = $3::uuid, false) AS lock_same_user,
       h.has_rows, h.claim_row_status, h.claim_row_stamp_requested,
       l.editing_role, l.editing_since, l.editing_until,
       COALESCE(l.editing_by = $2, false) AS mine,
       CASE WHEN COALESCE(l.editing_by = $2, false) THEN NULL ELSE u.display_name END AS editing_name,
       d.dismissed_at, dn.display_name AS dismissed_name,
       COALESCE(s.has_settings, false) AS has_settings, s.billing_start_at
FROM unnest($1::text[]) AS q(id)
LEFT JOIN invoice_claims c ON c.consultation_id = q.id
LEFT JOIN staff_users a ON a.id = c.attempt_by
LEFT JOIN LATERAL (
  SELECT count(*) > 0 AS has_rows,
         max(i.status) FILTER (WHERE i.invoice_id = c.invoice_id) AS claim_row_status,
         bool_and(i.stamp_requested) FILTER (WHERE i.invoice_id = c.invoice_id) AS claim_row_stamp_requested
  FROM invoices i WHERE i.consultation_id = q.id
) h ON true
LEFT JOIN consultation_edit_locks l ON l.consultation_id = q.id AND l.editing_until > now()
LEFT JOIN staff_users u ON u.id = l.editing_user_id
LEFT JOIN queue_dismissals d ON d.document_key = q.id AND d.restored_at IS NULL
LEFT JOIN staff_users dn ON dn.id = d.dismissed_by
LEFT JOIN LATERAL (SELECT true AS has_settings, billing_start_at FROM app_settings WHERE id = 1) s ON true`;
