import { randomBytes } from "node:crypto";

/**
 * U1 — the temporary password of `crear`/`resetear` (T8 8.4, moved from
 * `scripts/usuarios.ts`). Shared by the script and the web panel; shown once,
 * never stored in clear.
 */

/** No 0/O, 1/l/I: it is dictated or copied by hand. 56 symbols. */
export const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
export const PASSWORD_SYMBOLS = 20;
/** Largest multiple of 56 that fits a byte: bytes ≥ 224 are dropped (no modulo bias). */
const BYTE_LIMIT = 256 - (256 % PASSWORD_ALPHABET.length);

/** 20 random symbols in groups of 4 with hyphens (24 chars; hyphens are part of it). ~116 bits. */
export function generateTemporaryPassword(random: (size: number) => Uint8Array = randomBytes): string {
  const symbols: string[] = [];
  while (symbols.length < PASSWORD_SYMBOLS) {
    for (const byte of random(32)) {
      if (byte < BYTE_LIMIT) symbols.push(PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length]);
      if (symbols.length === PASSWORD_SYMBOLS) break;
    }
  }
  const groups: string[] = [];
  for (let i = 0; i < symbols.length; i += 4) groups.push(symbols.slice(i, i + 4).join(""));
  return groups.join("-");
}
