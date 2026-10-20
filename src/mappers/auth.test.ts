import { describe, expect, it } from "vitest";
import {
  AUTH_ERROR_MESSAGES,
  authErrorToSpanish,
  loginFormSchema,
  passwordChangeSchema,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  type LoginFormValues,
} from "@/mappers/auth";

describe("loginFormSchema", () => {
  const valid: LoginFormValues = { email: "recepcion@vetclinic.com", password: "S3gura#123" };

  it("parses a valid email + password", () => {
    expect(loginFormSchema.parse(valid)).toEqual(valid);
  });

  it("rejects a malformed email", () => {
    expect(() => loginFormSchema.parse({ ...valid, email: "no-arroba" })).toThrow();
  });

  it("14.20d: the login has no minimum length (a short password just fails as «incorrecta»), but an empty one is refused", () => {
    expect(loginFormSchema.parse({ ...valid, password: "abc123" }).password).toBe("abc123");
    const empty = loginFormSchema.safeParse({ ...valid, password: "   " });
    expect(empty.success).toBe(false);
    expect(empty.success ? "" : empty.error.issues[0].message).toBe("Escriba su contraseña");
  });

  it("trims surrounding whitespace on email and password", () => {
    const parsed = loginFormSchema.parse({ email: "  user@vet.com  ", password: "  password123  " });
    expect(parsed.email).toBe("user@vet.com");
    expect(parsed.password).toBe("password123");
  });
});

describe("authErrorToSpanish", () => {
  it("maps invalid_credentials to a Spanish message", () => {
    expect(authErrorToSpanish("invalid_credentials")).toBe(AUTH_ERROR_MESSAGES.invalid_credentials);
  });

  it("maps missing_credentials to a Spanish message", () => {
    expect(authErrorToSpanish("missing_credentials")).toBe(AUTH_ERROR_MESSAGES.missing_credentials);
  });

  it("maps rate_limited to a Spanish message", () => {
    expect(authErrorToSpanish("rate_limited")).toBe(AUTH_ERROR_MESSAGES.rate_limited);
  });

  it("falls back to default message for unknown codes", () => {
    expect(authErrorToSpanish("unknown_code")).toBe(AUTH_ERROR_MESSAGES.default);
    expect(authErrorToSpanish("")).toBe(AUTH_ERROR_MESSAGES.default);
  });

  it("never exposes raw stack traces", () => {
    const msg = authErrorToSpanish("invalid_credentials");
    expect(msg).not.toMatch(/Error|at\s.*\d|stack/i);
  });
});

describe("passwordChangeSchema (T8, 8.8)", () => {
  const CURRENT = "temporal-1";
  const values = (newPassword: string, extra: Record<string, string> = {}) => ({
    currentPassword: CURRENT, newPassword, confirmPassword: newPassword, ...extra,
  });
  const errorsOf = (v: unknown) => {
    const r = passwordChangeSchema.safeParse(v);
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  };

  it("minimum 10 characters (pregunta 4, lowered from 15 on 2026-10-13): 9 refused, 10 accepted", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(10);
    expect(errorsOf(values("a".repeat(9)))).toEqual(["newPassword: La contraseña nueva debe tener al menos 10 caracteres"]);
    expect(errorsOf(values("a".repeat(10)))).toEqual([]);
  });

  it("counts characters, not UTF-16 units: 9 emoji are still too short", () => {
    expect(errorsOf(values("🐶".repeat(9)))).toHaveLength(1);
    expect(errorsOf(values("🐶".repeat(10)))).toEqual([]);
  });

  it("maximum 128 in the same units as the login, so what is set can be typed into the login", () => {
    expect(errorsOf(values("a".repeat(PASSWORD_MAX_LENGTH)))).toEqual([]);
    expect(errorsOf(values("a".repeat(PASSWORD_MAX_LENGTH + 1)))).toHaveLength(1);
    const pw = "🐶".repeat(64) + "a"; // 65 characters, 129 UTF-16 units
    expect(errorsOf(values(pw))).toHaveLength(1);
    expect(loginFormSchema.safeParse({ email: "a@b.co", password: pw }).success).toBe(false);
  });

  it("trims like the login: the stored password is the one the login compares", () => {
    const parsed = passwordChangeSchema.parse(values("  una frase bastante larga  ", { currentPassword: ` ${CURRENT} ` }));
    expect(parsed.newPassword).toBe("una frase bastante larga");
    expect(parsed.currentPassword).toBe(CURRENT);
    expect(loginFormSchema.parse({ email: "a@b.co", password: "  una frase bastante larga  " }).password).toBe(parsed.newPassword);
    // Spaces only around it do not reach 10.
    expect(errorsOf(values("   corta   ".padEnd(20, " ")))).toHaveLength(1);
  });

  it("confirmation must match; new must differ from the current; current is required", () => {
    expect(errorsOf(values("una frase bastante larga", { confirmPassword: "otra frase bastante larga" })))
      .toEqual(["confirmPassword: Las contraseñas no coinciden"]);
    expect(errorsOf(values("la-misma-de-siempre-123", { currentPassword: "la-misma-de-siempre-123" })))
      .toEqual(["newPassword: La contraseña nueva debe ser distinta de la actual"]);
    expect(errorsOf(values("una frase bastante larga", { currentPassword: "  " })))
      .toEqual(["currentPassword: Escriba su contraseña actual"]);
  });

  it("every 8.8 error code has its own Spanish message", () => {
    for (const code of ["invalid_current_password", "password_equals_email", "session_changed"]) {
      expect(authErrorToSpanish(code)).not.toBe(authErrorToSpanish("default"));
    }
  });
});
