import { SESSION_TTL_SECONDS } from "@/services/sessionCookies";

/**
 * Pure Web Crypto JWT layer (HMAC-SHA256). No credentials, no HTTP — only the
 * token sign/verify + base64url codec. Runs in `proxy.ts` and Node server
 * actions with no external JWT dependency and no Node `Buffer`. Pure Web
 * Crypto, so it was runtime-agnostic and needed no change when A-4 moved the
 * authorization boundary from the Edge runtime to Node.
 *
 * Security (per 01_PROJECT_REQUIREMENTS §2):
 *   - Signature verified by crypto.subtle.verify (constant time).
 *   - Signing key from JWT_SECRET (min 16 chars).
 */
const ALG = "HS256";

/** The two roles a session can carry (`staff_users.role`, and the two env credential sets). */
export type SessionRole = "admin" | "employee";

/**
 * T8 (8.6, §13.2-C) — the claims a v2 session token signs:
 *   - `sub`: `staff_users.id`, or `"legacy:admin"`/`"legacy:employee"` for the
 *     shared env credentials while `LEGACY_SHARED_LOGIN` is on.
 *   - `role`: the role the token was issued with. The proxy routes on it; the
 *     DAL (`verifySession`) re-checks it against the row.
 *   - `sv`: session version. For a person, `HMAC(JWT_SECRET, "user:" + id +
 *     ":" + password_hash + ":" + session_epoch)`; for a legacy token, the A-3
 *     credential fingerprint. Computed by `sessionToken.ts`, never here.
 *   - `mcp`: must change password (`staff_users.must_change_password`).
 *   - `email`: display only; nothing authorizes on it.
 */
export interface SessionClaims {
  sub: string;
  role: SessionRole;
  sv: string;
  mcp: boolean;
  email: string;
}

/**
 * A decoded, signature- and expiry-checked v2 payload. `admin` is DERIVED from
 * `role` at decode time and never read from the token, so a token cannot carry
 * an `admin` that disagrees with its role.
 */
export interface SessionPayload extends SessionClaims {
  readonly admin: boolean;
  iat: number;
  exp: number;
}

/** Longest `sub` accepted: a uuid is 36, `legacy:employee` is 15. */
const MAX_SUB_LENGTH = 64;

/**
 * Strict shape check of a decoded body. A v1 token (`{ email, admin, cv }`,
 * before 8.6) has no `sub`/`role`/`sv`/`mcp` and fails here: one forced
 * re-login at deploy, as with A-3 (§13.4).
 */
function toPayload(body: unknown): SessionPayload | null {
  if (typeof body !== "object" || body === null) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.sub !== "string" || b.sub.length === 0 || b.sub.length > MAX_SUB_LENGTH) return null;
  if (b.role !== "admin" && b.role !== "employee") return null;
  if (typeof b.sv !== "string" || b.sv.length === 0) return null;
  if (typeof b.mcp !== "boolean") return null;
  if (typeof b.email !== "string") return null;
  if (!Number.isFinite(b.iat) || !Number.isFinite(b.exp)) return null;
  return Object.freeze({
    sub: b.sub,
    role: b.role,
    sv: b.sv,
    mcp: b.mcp,
    email: b.email,
    admin: b.role === "admin",
    iat: b.iat as number,
    exp: b.exp as number,
  });
}

function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET no configurado.");
  }
  return secret;
}

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(getSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** Base64url encode (Web-API only — works in Edge runtime and Node). */
export function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * HMAC-SHA256 a message under JWT_SECRET, base64url-encoded.
 *
 * Exposed so the credential layer (`auth.ts`) can derive the A-3 credential
 * fingerprint without importing the signing key or re-implementing HMAC. This
 * file still reads NO credential env var — the caller supplies the message,
 * and JWT_SECRET remains the only secret this module knows.
 */
export async function hmacBase64Url(message: string): Promise<string> {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(message));
  return base64url(new Uint8Array(sig));
}

/** Base64url decode to bytes (Web-API only — works in Edge runtime and Node). */
function base64urlDecode(str: string): Uint8Array<ArrayBuffer> {
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Sign a v2 session token (expiry = SESSION_TTL_SECONDS, currently 8h — see A-3
 * in sessionCookies.ts). The claims come from `sessionToken.ts`, which owns
 * how `sub` and `sv` are derived; this module reads no credential and no row.
 */
export async function signSessionToken(claims: SessionClaims): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  // Explicit fields, not a spread: nothing but these claims is ever signed.
  const body = {
    sub: claims.sub,
    role: claims.role,
    sv: claims.sv,
    mcp: claims.mcp,
    email: claims.email,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const headerB64 = base64url(new TextEncoder().encode(JSON.stringify({ alg: ALG, typ: "JWT" })));
  const payloadB64 = base64url(new TextEncoder().encode(JSON.stringify(body)));
  const data = `${headerB64}.${payloadB64}`;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(data)));
  return `${data}.${base64url(sig)}`;
}

/**
 * Verify signature + expiry + v2 shape ONLY. Returns the payload on success,
 * null on any failure.
 *
 * NOT the session check. It does not know whether `sv` still matches the
 * credential (legacy) or the `staff_users` row (person): `sessionToken.ts`
 * (`verifySessionOptimistic`, no I/O, for the proxy) and `auth.ts`
 * (`verifySession`, the DAL) own those rules.
 *
 * The lower-level name is the guardrail: importing `verifySignedToken` outside
 * those two modules means skipping revocation, and it should look like it.
 */
export async function verifySignedToken(token: string): Promise<SessionPayload | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const data = `${headerB64}.${payloadB64}`;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(),
      base64urlDecode(sigB64),
      new TextEncoder().encode(data),
    );
    if (!valid) return null;
    const payload = toPayload(JSON.parse(new TextDecoder().decode(base64urlDecode(payloadB64))));
    if (!payload || Math.floor(Date.now() / 1000) >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}
