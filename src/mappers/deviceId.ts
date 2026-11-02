/**
 * Workstation id for the soft edit lock (T5, §9.2-C of docs/AUDIT_REPORT.md):
 * 32 lowercase hex chars (a v4 UUID without hyphens), generated once per browser
 * and sent in `X-Device-Id`. Advisory only — it never decides anything fiscal.
 *
 * The same pattern is the `CHECK` on `consultation_edit_locks.editing_by` in
 * docs/sql/SQL_T5_cola.sql; src/test/editLocksSchema.test.ts fails if they diverge.
 */
export const DEVICE_ID_PATTERN = /^[0-9a-f]{32}$/;

/**
 * Mint a new workstation id. Not `generateIdempotencyKey`: that one truncates to
 * Siigo's 30-char limit and would fail `DEVICE_ID_PATTERN`.
 */
export function generateDeviceId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
