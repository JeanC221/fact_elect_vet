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
 *     scrypt.<N>.<r>.<p>.<salt base64url>.<derived key base64url>
 *
 * Self-describing on purpose. The work factor travels WITH each hash instead of
 * being pinned in the verifier, so raising N later is a credential
 * regeneration, not a second code migration — and hashes issued under the old
 * factor keep verifying until they are replaced.
 *
 * ## Why `.` and not `$`, which is what crypt/bcrypt/argon2 use
 *
 * Because this value's whole job is to live in an environment variable, and `$`
 * loses that fight. Next.js loads `.env.local` through dotenv + dotenv-expand,
 * which treats `$NAME` inside a value as a variable reference and substitutes
 * the empty string for anything undefined. Measured, not assumed: a v1 value of
 * the shape
 *   scrypt$16384$8$1$<salt>$<derived>
 * arrived at `process.env` collapsed to a single corrupt segment instead of six
 * — with double quotes, with single quotes and with no quotes alike. Only
 * backslash-escaping every separator survived, which is a trap to leave in the
 * path of whoever pastes the credential.
 *
 * `.` is not in the base64url alphabet (A–Z a–z 0–9 - _), so the split stays
 * unambiguous, and no shell or env loader touches it. It is the same reason JWT
 * uses `.` between its segments.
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
 * regenerate" invisible. `describeStoredHash` exists so the caller can say so
 * loudly instead — and, after a real hour lost to it, can name WHICH paste
 * accident broke the value. This ships alongside A-3, which already forces one credential
 * regeneration and one redeploy — so it costs the owner nothing extra.
 */

/**
 * Work factor. T8 (8.2) raised it from the N=2^14/r=8/p=1 baseline to
 * N=2^17/r=8/p=1, the first row of the OWASP Password Storage Cheat Sheet:
 * 128 * N * r = 128 MiB per derivation, under the 256 MiB `maxmem` that
 * `derive` passes. Hashes issued under 2^14 keep verifying — the parameters
 * travel with each hash — and `needsRehash` says when one should be re-derived
 * after a successful login. If the Vercel function cannot afford 2^17 (latency
 * well over ~1 s or memory), the fallback is OWASP's 2^16/r=8/p=2, not
 * something weaker.
 */
export const SCRYPT_PARAMS = { N: 131072, r: 8, p: 1, keylen: 32 } as const;

const SALT_BYTES = 16;
const PREFIX = "scrypt";
/** Separator. See the note above on why this is not `$`. */
const SEP = ".";

/** Node's Buffer base64url, kept in one place so encode/decode cannot drift. */
function toB64Url(bytes: Buffer): string {
  return bytes.toString("base64url");
}

function derive(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // maxmem must cover 128 * N * r; Node's default 32MB fits only 2^14, so it
    // is raised to 256MB: twice what the current 2^17 needs.
    scrypt(password, salt, keylen, { N, r, p, maxmem: 256 * 1024 * 1024 }, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

/** Hash a password for storage (env credential today, `staff_users.password_hash` under T8). */
export async function hashPassword(password: string): Promise<string> {
  const { N, r, p, keylen } = SCRYPT_PARAMS;
  const salt = randomBytes(SALT_BYTES);
  const derived = await derive(password, salt, N, r, p, keylen);
  return [PREFIX, N, r, p, toB64Url(salt), toB64Url(derived)].join(SEP);
}

/**
 * T8 (8.7) — a value in the stored format at the CURRENT `SCRYPT_PARAMS`, with
 * a random salt and a random "derived key", that no password verifies against
 * (2^-256). The login derives against it when there is no usable credential, so
 * that attempt costs one full derivation like a real one. Built WITHOUT
 * deriving: the caller memoizes it per instance.
 */
export function decoyPasswordHash(): string {
  const { N, r, p, keylen } = SCRYPT_PARAMS;
  return [PREFIX, N, r, p, toB64Url(randomBytes(SALT_BYTES)), toB64Url(randomBytes(keylen))].join(SEP);
}

/** What is wrong with a stored credential, if anything. */
export type StoredHashDiagnosis =
  | { kind: "ok"; reason: "" }
  | { kind: "empty" | "legacy_sha256" | "dollar_format" | "quoted" | "whitespace" | "malformed"; reason: string };

/**
 * Diagnose a stored credential WITHOUT the password.
 *
 * This exists because of a real hour lost: a stored value broken by
 * dotenv-expand produced "el correo o la contraseña son incorrectos", which
 * sent the operator hunting for a typo in a password that was perfectly
 * correct. A credential that cannot possibly verify is a DEPLOYMENT fault, and
 * the system has to say so — "fail loudly, never silently" applies to
 * configuration exactly as it applies to fiscal data.
 *
 * The caller logs `reason` server-side and shows the user a generic
 * configuration message; the reason names the likely cause, because in practice
 * the cause is always one of a handful of paste accidents.
 */
export function describeStoredHash(stored: string): StoredHashDiagnosis {
  if (stored.length === 0) {
    return { kind: "empty", reason: "la variable está vacía o no está definida" };
  }
  if (stored !== stored.trim()) {
    return {
      kind: "whitespace",
      reason: "el valor lleva espacios o un salto de línea al principio o al final — recórtelo al pegarlo",
    };
  }
  const quoted =
    (stored.startsWith('"') && stored.endsWith('"')) ||
    (stored.startsWith("'") && stored.endsWith("'"));
  if (quoted) {
    return {
      kind: "quoted",
      reason:
        "el valor llegó con sus comillas incluidas — al pegarlo en Vercel va SIN comillas, esas son del archivo .env",
    };
  }
  if (stored.startsWith(`${PREFIX}$`)) {
    return {
      kind: "dollar_format",
      reason:
        "es el formato anterior con separador `$`, que dotenv-expand destruye al leer .env.local — " +
        "regenere el hash con scripts/gen-password-hash.ts (ahora usa `.`)",
    };
  }
  if (!stored.startsWith(`${PREFIX}${SEP}`)) {
    // Starts with the prefix but carries no separator at all: this is a scrypt
    // value that something ATE, not an old SHA-256 — a SHA-256 never begins
    // with "scrypt". Saying "looks like the legacy format" here would be a
    // confidently wrong diagnosis, which is worse than none.
    if (stored.startsWith(PREFIX)) {
      return {
        kind: "malformed",
        reason:
          "empieza por `scrypt` pero no tiene separadores — el valor fue destruido al leerse, " +
          "típicamente por expansión de variables en un archivo .env; regenérelo y péguelo tal cual",
      };
    }
    return {
      kind: "legacy_sha256",
      reason:
        "no empieza por `scrypt.` — parece el SHA-256 sin sal anterior a D1; regenérelo con scripts/gen-password-hash.ts",
    };
  }
  const parts = stored.split(SEP);
  if (parts.length !== 6) {
    return {
      kind: "malformed",
      reason: `se esperaban 6 segmentos separados por "." y llegaron ${parts.length} — el valor está truncado o le faltan separadores`,
    };
  }
  const [, rawN, rawR, rawP, rawSalt, rawDerived] = parts;
  for (const [name, raw] of [["N", rawN], ["r", rawR], ["p", rawP]] as const) {
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) {
      return { kind: "malformed", reason: `el parámetro ${name} no es un entero válido` };
    }
  }
  if (rawSalt.length === 0 || rawDerived.length === 0) {
    return { kind: "malformed", reason: "la sal o la derivada están vacías" };
  }
  return { kind: "ok", reason: "" };
}

/** A stored hash split into its parts, or null if it is not the `scrypt.` format. */
function parseStored(
  stored: string,
): { N: number; r: number; p: number; salt: Buffer; derived: Buffer } | null {
  const parts = stored.split(SEP);
  if (parts.length !== 6 || parts[0] !== PREFIX) return null;
  const [, rawN, rawR, rawP, rawSalt, rawDerived] = parts;
  const N = Number(rawN);
  const r = Number(rawR);
  const p = Number(rawP);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return null;
  if (N < 2 || r < 1 || p < 1) return null;
  // Buffer.from(…, "base64url") never throws: it skips characters outside the
  // alphabet, so garbage decodes short or empty and is caught by the length.
  const salt = Buffer.from(rawSalt, "base64url");
  const derived = Buffer.from(rawDerived, "base64url");
  if (salt.length === 0 || derived.length === 0) return null;
  return { N, r, p, salt, derived };
}

/**
 * Verify a password against a stored scrypt hash.
 *
 * Returns false — never throws — for a legacy hash, a malformed value, or a
 * wrong password. Comparison is constant-time over the derived bytes.
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseStored(stored);
  if (!parsed) return false;
  const { N, r, p, salt, derived: expected } = parsed;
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

/**
 * Whether a stored hash should be re-derived under the current parameters.
 *
 * Called only AFTER `verifyPassword` succeeded — that is the one moment the
 * plaintext is at hand to re-derive with. True when N, r, p or the key length
 * differ from `SCRYPT_PARAMS` in either direction, or the salt is shorter than
 * the one `hashPassword` draws: the current parameters are the policy, and a
 * later deliberate drop (e.g. to OWASP's 2^16/p=2 if 2^17 does not fit the
 * function) must converge too. A value this module cannot
 * parse also answers true; it cannot have just verified, so the caller never
 * acts on it, and "keep it" would be the wrong default anyway.
 */
export function needsRehash(stored: string): boolean {
  const parsed = parseStored(stored);
  if (!parsed) return true;
  const { N, r, p, keylen } = SCRYPT_PARAMS;
  return (
    parsed.N !== N ||
    parsed.r !== r ||
    parsed.p !== p ||
    parsed.derived.length !== keylen ||
    parsed.salt.length < SALT_BYTES
  );
}
