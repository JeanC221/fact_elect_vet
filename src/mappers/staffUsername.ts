import { parseEmail } from "@/mappers/staffAdminRules";

/**
 * «Crear usuario» asks for the user only; the app adds the domain (Jean, 2026-11-23). Pure: the drawer
 * builds the email with it, and the server still validates the email it receives (`parseEmail`).
 */
export const STAFF_EMAIL_DOMAIN = "38plus.com";

/** 2–40 characters, a–z, 0–9, `.`, `_`, `-`; starts and ends with a letter or digit. No accents, spaces or `@`. */
const USERNAME = /^[a-z0-9][a-z0-9._-]{0,38}[a-z0-9]$/;

export type UsernameResult = { ok: true; username: string; email: string } | { ok: false; message: string };

export function parseUsername(raw: string): UsernameResult {
  const username = raw.trim().toLowerCase();
  if (username.includes("@")) return { ok: false, message: `Escriba solo el usuario, sin @: la app agrega @${STAFF_EMAIL_DOMAIN}.` };
  if (!USERNAME.test(username)) {
    return { ok: false, message: "Use de 2 a 40 caracteres: letras sin tilde, números, punto, guion o guion bajo; sin espacios." };
  }
  const email = parseEmail(`${username}@${STAFF_EMAIL_DOMAIN}`);
  return email === null ? { ok: false, message: "Ese usuario no es válido." } : { ok: true, username, email };
}

/** The email the account will have, or `null` when the user is not valid. */
export function usernameToEmail(raw: string): string | null {
  const r = parseUsername(raw);
  return r.ok ? r.email : null;
}
