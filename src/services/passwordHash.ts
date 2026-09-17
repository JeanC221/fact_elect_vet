import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * D1 — staff password hashing.
 *
 * Replaces the unsalted, single-round SHA-256 that `auth.ts` used, and that A-2
 * documented as a false claim of irreversibility: it is fast, has no per-install
 * salt, and a leaked `ADMIN_PASSWORD_HASH` / `EMPLOYEE_PASSWORD_HASH` is
 * crackable offline against a dictionary — a real risk for the kind of password
 * a small clinic picks. Anyone with read access to the Vercel environment
 * (dashboard, `vercel env pull`, a Preview scope shared too widely) has that
 * hash.
 *
 * ## Stored format
 *
 *     scrypt$<N>$<r>$<p>$<salt base64url>$<derived key base64url>
 *
 * Self-describing on purpose. The work factor travels WITH each hash instead of
 * being pinned in the verifier, so raising N later is a credential
 * regeneration, not a second code migration — and hashes issued under the old
 * factor keep verifying until they are replaced.
 *
 * ## Why scrypt and not PBKDF2 via Web Crypto
 *
 * `crypto.subtle` has no scrypt, and the rest of the auth stack is deliberately
 * Web-Crypto-only so it stays runtime-agnostic. That constraint does not bind
 * here: A-4 moved the authorization boundary to Node permanently (`proxy.ts`
 * "ALWAYS runs on the Node.js runtime and its runtime is NOT configurable"), and
 * password hashing only ever runs in the login server action anyway. Against an
 * offline attacker with GPUs, scrypt's memory-hardness is worth appreciably more
 * per unit of defender cost than PBKDF2's iteration count.
 *
 * ## Why no compatibility fallback for the old format
 *
 * `verifyPassword` returns false for a legacy hash rather than accepting it.
 * A dual-format verifier would leave the weak path alive behind a fallback that
 * nobody ever comes back to remove, and would make "the owner forgot to
 * regenerate" invisible. `isLegacyHash` exists so the caller can say so loudly
 * instead. This ships alongside A-3, which already forces one credential
 * regeneration and one redeploy — so it costs the owner nothing extra.
 */

/**
 * Work factor. N=16384/r=8/p=1 is the long-standing baseline and needs ~16MB,
 * which sits under Node's default 32MB `maxmem`; `maxmem` is still passed
 * explicitly so that raising N later fails on a deliberate edit rather than on
 * an opaque default.
 */
export const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1, keylen: 32 } as const;

const SALT_BYTES = 16;
const PREFIX = "scrypt";

/** Node's Buffer base64url, kept in one place so encode/decode cannot drift. */
function toB64Url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

function derive(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // maxmem must cover 128 * N * r; the default 32MB is exactly the ceiling for
    // the baseline params, so it is raised here to leave headroom for a future N.
    scrypt(password, salt, keylen, { N, r, p, maxmem: 256 * 1024 * 1024 }, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

/** Hash a password for storage in ADMIN_PASSWORD_HASH / EMPLOYEE_PASSWORD_HASH. */
export async function hashPassword(password: string): Promise<string> {
  const { N, r, p, keylen } = SCRYPT_PARAMS;
  const salt = randomBytes(SALT_BYTES);
  const derived = await derive(password, salt, N, r, p, keylen);
  return [PREFIX, N, r, p, toB64Url(salt), toB64Url(derived)].join("$");
}

/**
 * True when `stored` is the pre-D1 bare base64url SHA-256 rather than a scrypt
 * hash. Used by the caller to fail loudly ("regenerate the hashes") instead of
 * reporting a plain wrong-password.
 */
export function isLegacyHash(stored: string): boolean {
  return stored.length > 0 && !stored.startsWith(`${PREFIX}$`);
}

/**
 * Verify a password against a stored scrypt hash.
 *
 * Returns false — never throws — for a legacy hash, a malformed value, or a
 * wrong password. Comparison is constant-time over the derived bytes.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== PREFIX) return false;
  const [, rawN, rawR, rawP, rawSalt, rawDerived] = parts;
  const N = Number(rawN);
  const r = Number(rawR);
  const p = Number(rawP);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (N < 2 || r < 1 || p < 1) return false;
  let salt: Buffer;
  let expected: Buffer;
  try {
    salt = Buffer.from(rawSalt, "base64url");
    expected = Buffer.from(rawDerived, "base64url");
  } catch {
    return false;
  }
  if (salt.length === 0 || expected.length === 0) return false;
  let actual: Buffer;
  try {
    actual = await derive(password, salt, N, r, p, expected.length);
  } catch {
    // Unreachable for well-formed parameters; a hostile N would blow maxmem
    // rather than hang, and that is a rejection, not a crash.
    return false;
  }
  // Lengths are equal by construction (keylen === expected.length), so
  // timingSafeEqual cannot throw here.
  return timingSafeEqual(actual, expected);
}
