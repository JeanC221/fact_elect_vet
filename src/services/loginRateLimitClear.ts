import { rateLimitKey } from "@/services/loginRateLimitStore";
import { normalizeStaffEmail } from "@/schemas/staffUser";

/**
 * UP1 (`docs/PLAN_USUARIOS_PULIDO.md`) — «Quitar bloqueo»: the login freno's
 * row of ONE email, by the same HMAC key the login computes (`rateLimitKey`,
 * H-3: never the `rl:email:` format copied by hand).
 *
 * Only the email row, never the IP's (P-UP3): the clinic has one NAT exit, the
 * IP row protects everyone. `kind = 'email'` is in the SQL as well as in the
 * hash, so no caller can delete an IP row through here. Holding only that one
 * row cannot deadlock with the login's IP → email order (§13.2-D.3).
 */

interface QueryLike {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

export const DELETE_EMAIL_LOCKOUT_SQL = `DELETE FROM login_rate_limits
WHERE email_hash = $1 AND kind = 'email'`;

export const READ_EMAIL_LOCKOUTS_SQL = `SELECT email_hash, locked_until FROM login_rate_limits
WHERE kind = 'email' AND email_hash = ANY($1::text[])`;

async function emailKey(email: string): Promise<string> {
  return (await rateLimitKey("email", normalizeStaffEmail(email))).hash;
}

/**
 * Deletes the email's row (attempts and lockout): the person has 5 fresh
 * attempts. `true` = there was a row. Run it inside the caller's transaction
 * (its `lock_timeout` bounds the wait behind a login holding the row).
 * Accepted: a wrong-password login already in flight (reserved, not yet
 * checked) is not re-counted after the delete — at most those in flight.
 */
export async function clearEmailLockout(q: QueryLike, email: string): Promise<boolean> {
  const res = await q.query(DELETE_EMAIL_LOCKOUT_SQL, [await emailKey(email)]);
  return (res.rowCount ?? 0) > 0;
}

/**
 * `lockedUntil` (ms) of each email while it is in the future, else `null`.
 * Every asked email gets an entry. A `locked_until` that is not a number
 * throws: reading it as «not locked» would hide the lockout.
 */
export async function readEmailLockoutRows(q: QueryLike, emails: readonly string[], now: number): Promise<Map<string, number | null>> {
  const keys = await Promise.all(emails.map(async (email) => [email, await emailKey(email)] as const));
  const { rows } = await q.query(READ_EMAIL_LOCKOUTS_SQL, [keys.map(([, hash]) => hash)]);
  const byHash = new Map<string, number | null>();
  for (const row of rows) {
    const raw = row.locked_until;
    const until = raw === null ? null : Number(raw);
    if (until !== null && !Number.isSafeInteger(until)) throw new Error("login_rate_limits.locked_until ilegible.");
    byHash.set(String(row.email_hash), until);
  }
  return new Map(keys.map(([email, hash]) => {
    const until = byHash.get(hash) ?? null;
    return [email, until !== null && until > now ? until : null];
  }));
}
