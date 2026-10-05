import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Task 6.8 — machine authentication for the scheduled reconciliation
 * (`docs/AUDIT_REPORT.md` §8.2-E). The hourly GitHub workflow sends
 * `Authorization: Bearer <CRON_SECRET>` (the name Vercel Cron uses, in case it
 * is ever migrated there).
 *
 * - Secret unset or shorter than 32 characters → 503, fail-closed: a weak or
 *   missing secret never opens the route, and the caller learns it is a server
 *   configuration problem, not a wrong token.
 * - The stored secret is trimmed first: a value pasted into Vercel with a
 *   trailing newline would otherwise never match the header token (which
 *   `bearerToken` already reads without surrounding whitespace) and fail as a
 *   confusing 401 on every run.
 * - Both sides are hashed with SHA-256 and compared with `timingSafeEqual`:
 *   equal-length buffers whatever the token length, so neither the content nor
 *   the length of the secret leaks through timing.
 *
 * `bearerToken` is also what `proxy.ts` uses to decide whether a request on the
 * exempt route skips the cookie check: one predicate, so the proxy can never
 * wave through a request the handler then treats as a session request.
 */

export const MIN_CRON_SECRET_LENGTH = 32;

/** RFC 6750 §2.1 — the scheme is case-insensitive; the token is everything after the whitespace. */
const BEARER = /^Bearer[ \t]+(\S+)[ \t]*$/i;

/** The token of an `Authorization: Bearer …` header, or null when the header is absent or another scheme. */
export function bearerToken(headers: Headers): string | null {
  const match = BEARER.exec(headers.get("authorization") ?? "");
  return match ? match[1] : null;
}

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; code: "unauthorized" | "cron_not_configured"; message: string };

const sha256 = (value: string): Buffer => createHash("sha256").update(value, "utf8").digest();

/** Check `token` against `CRON_SECRET`. Never throws. */
export function verifyCronSecret(
  token: string | null,
  env: Readonly<Record<string, string | undefined>> = process.env,
): CronAuthResult {
  const secret = env.CRON_SECRET?.trim();
  if (!secret || secret.length < MIN_CRON_SECRET_LENGTH) {
    return {
      ok: false,
      status: 503,
      code: "cron_not_configured",
      message: "La reconciliación programada no está configurada en el servidor.",
    };
  }
  if (!token || !timingSafeEqual(sha256(token), sha256(secret))) {
    return { ok: false, status: 401, code: "unauthorized", message: "Credencial de máquina inválida." };
  }
  return { ok: true };
}
