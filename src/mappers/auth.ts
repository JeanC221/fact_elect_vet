import { z } from "zod";

/**
 * Pure auth layer (no side effects, no crypto, no HTTP).
 * Runtime validation for the employee login form + Spanish error translation.
 */

/** Form values validated against the login schema. */
export interface LoginFormValues {
  email: string;
  password: string;
}

/**
 * T8 (8.7, pregunta 4): longest password anyone may set. Also bounds what a
 * login sends to scrypt. The 10-character MINIMUM applies where a password is
 * chosen (8.8), not here: a stored password may predate a policy change, and
 * the login must not tell «too short» apart from «wrong».
 */
export const PASSWORD_MAX_LENGTH = 128;

/** Zod schema for the employee login form (client + server shared). */
export const loginFormSchema = z.object({
  email: z.string().trim().min(1, "El correo es obligatorio").email("El correo no es válido"),
  password: z
    .string()
    .trim()
    .min(1, "Escriba su contraseña")
    // UTF-16 units, like `newPassword` below: zod 4's `.max()` counts code points (F-15).
    .refine((p) => p.length <= PASSWORD_MAX_LENGTH, `La contraseña no puede tener más de ${PASSWORD_MAX_LENGTH} caracteres`),
});

/**
 * T8 (8.8, pregunta 4): shortest password a person may choose. Jean lowered it
 * from 15 to 10 on 2026-10-13 (internal tool, five accounts, per-email and
 * per-IP limits, scrypt 2^17); NIST SP 800-63B-4 §3.1.1.2 asks 15 for a
 * single-factor password, so this is a documented deviation. Counted in
 * characters (code points), not UTF-16 units: an emoji is one character.
 */
export const PASSWORD_MIN_LENGTH = 10;

/** Form values of `/settings/password`. */
export interface PasswordChangeFormValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/**
 * T8 (8.8, §13.2-E) — the password-change form (client + server shared).
 * Same normalization as `loginFormSchema` (`trim`), so the password stored is
 * exactly the one the login will compare. The maximum stays in UTF-16 units,
 * as in the login: a longer one could be set but never typed into the login.
 * «≠ email» needs the row, so `changeStaffPassword` checks it.
 */
export const passwordChangeSchema = z
  .object({
    currentPassword: z
      .string()
      .trim()
      .min(1, "Escriba su contraseña actual")
      .refine((p) => p.length <= PASSWORD_MAX_LENGTH, `La contraseña no puede tener más de ${PASSWORD_MAX_LENGTH} caracteres`),
    newPassword: z
      .string()
      .trim()
      .refine((p) => [...p].length >= PASSWORD_MIN_LENGTH, `La contraseña nueva debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres`)
      .refine((p) => p.length <= PASSWORD_MAX_LENGTH, `La contraseña nueva no puede tener más de ${PASSWORD_MAX_LENGTH} caracteres`),
    confirmPassword: z.string().trim(),
  })
  .refine((v) => v.confirmPassword === v.newPassword, {
    path: ["confirmPassword"],
    message: "Las contraseñas no coinciden",
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "La contraseña nueva debe ser distinta de la actual",
  });

/**
 * Spanish user-facing messages per auth error code (no raw traces to UI).
 * T8 (8.7): an unknown email, a deactivated person and a wrong password all
 * answer `invalid_credentials` — the message never says which one it was.
 */
export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  invalid_credentials:
    "El correo o la contraseña son incorrectos. Verifique sus credenciales e intente nuevamente.",
  missing_credentials:
    "Faltan credenciales de acceso. Contacte al administrador del sistema.",
  store_unavailable:
    "No se pudo verificar el acceso en este momento. Intente nuevamente en unos minutos.",
  rate_limited:
    "Demasiados intentos fallidos. Espere unos segundos e intente nuevamente.",
  // T8 (8.8) — `/settings/password`.
  invalid_current_password: "La contraseña actual no es correcta.",
  password_equals_email: "La contraseña nueva no puede ser su correo.",
  session_changed:
    "Su cuenta cambió mientras tanto (contraseña restablecida o acceso desactivado). Inicie sesión de nuevo.",
  default: "No se pudo iniciar sesión. Intente nuevamente.",
};

/** «Locked out» answer of the login rate limit (login and `/settings/password`). */
export function lockoutMessage(retryAfterSeconds: number): string {
  const minutes = Math.ceil(retryAfterSeconds / 60);
  return `Demasiados intentos fallidos. Espere ${minutes} minuto${minutes === 1 ? "" : "s"} e intente nuevamente.`;
}

/** Translate any auth failure code into a Spanish user-facing message. */
export function authErrorToSpanish(code: string): string {
  return AUTH_ERROR_MESSAGES[code] ?? AUTH_ERROR_MESSAGES.default;
}
