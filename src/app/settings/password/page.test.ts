import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { ReactElement } from "react";

/**
 * T8 (8.8, §13.2-E) — `/settings/password`: the page and its server action.
 * `changeStaffPassword` (the rules) is tested in `passwordChange.test.ts`;
 * here, the wiring: the login's rate limit around it, the reissued cookie,
 * `staff.password_changed` after answering, and the refusals.
 */

const { findStaffUserById, query, afterTasks, verifySession, changeStaffPassword, reserve, release, cookieSet, redirect } = vi.hoisted(() => ({
  findStaffUserById: vi.fn(),
  query: vi.fn(),
  afterTasks: [] as Array<() => unknown>,
  verifySession: vi.fn(),
  changeStaffPassword: vi.fn(),
  reserve: vi.fn(),
  release: vi.fn(),
  cookieSet: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${url}` });
  }),
}));

vi.mock("@/services/db", () => ({ getPool: () => ({ query }) }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "old-token" }), set: cookieSet }),
  headers: async () => new Headers({ "x-vercel-id": "cle1::abc-123", "x-forwarded-for": "203.0.113.9" }),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/services/loginRateLimitStore", () => ({ reserveLoginAttempt: reserve, releaseLoginAttempt: release }));
// L-08: the page reads the person's name; mocked so `query` keeps counting only audit writes.
vi.mock("@/services/staffUserStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/staffUserStore")>()),
  findStaffUserById,
}));
vi.mock("@/services/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/auth")>()),
  verifySession,
  changeStaffPassword,
}));

import PasswordPage from "./page";
import { AuthError, StaffUserStoreError } from "@/services/auth";
import { authErrorToSpanish, type PasswordChangeFormValues } from "@/mappers/auth";
import { PasswordChangeForm } from "@/components/PasswordChangeForm";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

type Action = (values: PasswordChangeFormValues) => Promise<{ error: string | null }>;

const ID = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
const PERSON = { sub: ID, role: "employee", admin: false, mcp: true, email: "ana@clinica.co", sv: "x", iat: 0, exp: 0 };
const VALUES = { currentPassword: "temporal-1", newPassword: "una frase larga y mía", confirmPassword: "una frase larga y mía" };
const RESERVATION = { reservedAt: 1, keys: [] };

function find(node: unknown, match: (el: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | null {
  if (!node || typeof node !== "object") return null;
  const el = node as ReactElement<Record<string, unknown>>;
  if (!el.props) return null;
  if (match(el)) return el;
  const children = Array.isArray(el.props.children) ? el.props.children : [el.props.children];
  for (const child of children) {
    const found = find(child, match);
    if (found) return found;
  }
  return null;
}

const isForm = (el: ReactElement<Record<string, unknown>>) => el.type === PasswordChangeForm;

async function changeAction(): Promise<Action> {
  const form = find(await PasswordPage(), isForm);
  if (!form) throw new Error("PasswordChangeForm not found");
  return form.props.action as Action;
}

async function submit(values: PasswordChangeFormValues = VALUES): Promise<unknown> {
  const action = await changeAction();
  try {
    return await action(values);
  } catch (err) {
    return { thrown: (err as { digest?: string }).digest };
  }
}

async function runAfterTasks(): Promise<void> {
  while (afterTasks.length) await afterTasks.shift()!();
}

beforeEach(() => {
  query.mockReset();
  findStaffUserById.mockReset();
  findStaffUserById.mockResolvedValue({ displayName: "Ana Pérez" });
  query.mockResolvedValue({ rowCount: 1 });
  afterTasks.length = 0;
  verifySession.mockReset();
  verifySession.mockResolvedValue(PERSON);
  changeStaffPassword.mockReset();
  changeStaffPassword.mockResolvedValue({ token: "new-token", admin: false, role: "employee", userId: ID, displayName: "Ana Pérez" });
  reserve.mockReset();
  reserve.mockResolvedValue({ allowed: true, reservation: RESERVATION });
  release.mockReset();
  release.mockResolvedValue(undefined);
  cookieSet.mockReset();
  redirect.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("PasswordPage — render", () => {
  it("no valid session ⇒ /login", async () => {
    verifySession.mockResolvedValue(null);
    await expect(PasswordPage()).rejects.toMatchObject({ digest: "NEXT_REDIRECT;/login" });
  });

  it("with mcp, shows who is signed in (name · email); a failed name read leaves only the email", async () => {
    const text = (node: unknown): string => JSON.stringify(node);
    expect(text(await PasswordPage())).toContain("Ana Pérez");
    findStaffUserById.mockRejectedValue(new Error("db down"));
    const page = text(await PasswordPage());
    expect(page).not.toContain("Ana Pérez");
    expect(page).toContain("ana@clinica.co");
  });

  it("a person gets the form (with their email for password managers); with mcp, no way back to the panel", async () => {
    const page = await PasswordPage();
    expect(find(page, isForm)?.props.email).toBe("ana@clinica.co");
    expect(find(page, (el) => el.props.href === "/settings")).toBeNull();
  });

  it("without mcp the frame (SettingsShell) draws the way back: no own back link, logout button or <main> (UX11 · P-01)", async () => {
    verifySession.mockResolvedValue({ ...PERSON, mcp: false });
    const page = await PasswordPage();
    expect(find(page, (el) => el.props.href === "/settings")).toBeNull();
    expect(find(page, (el) => el.type === "main")).toBeNull();
    expect(find(page, (el) => el.type === "form")).toBeNull();
    expect(find(page, isForm)?.props.email).toBe("ana@clinica.co");
  });

  it("with mcp the page keeps its own bare frame and its way out", async () => {
    const page = await PasswordPage();
    expect(find(page, (el) => el.type === "main")).not.toBeNull();
    expect(find(page, (el) => el.type === "form")).not.toBeNull();
  });

  it("staff_users unreadable ⇒ the error propagates to error.tsx (neither /login nor the form)", async () => {
    verifySession.mockRejectedValue(new StaffUserStoreError("timeout", "x"));
    await expect(PasswordPage()).rejects.toBeInstanceOf(StaffUserStoreError);
  });
});

describe("changePasswordAction — success", () => {
  it("rate limit → change → limit cleared → new cookie → redirect /, event after the answer", async () => {
    expect(await submit()).toEqual({ thrown: "NEXT_REDIRECT;/?aviso=clave" });
    expect(reserve.mock.calls[0][0]).toBe("ana@clinica.co"); // same email key as the login
    expect(changeStaffPassword).toHaveBeenCalledWith(PERSON, VALUES.currentPassword, VALUES.newPassword);
    expect(release).toHaveBeenCalledWith(RESERVATION, "success");
    expect(cookieSet).toHaveBeenCalledWith(expect.objectContaining({ name: SESSION_COOKIE_NAME, value: "new-token", httpOnly: true }));
    expect(cookieSet).toHaveBeenCalledWith(expect.objectContaining({ name: "vet_role", value: "user" }));
    expect(cookieSet).toHaveBeenCalledWith(expect.objectContaining({ name: "vet_name", value: "Ana Pérez" }));
    expect(reserve.mock.invocationCallOrder[0]).toBeLessThan(changeStaffPassword.mock.invocationCallOrder[0]);
    expect(cookieSet.mock.invocationCallOrder[2]).toBeLessThan(redirect.mock.invocationCallOrder[0]);

    expect(query).not.toHaveBeenCalled();
    await runAfterTasks();
    const params = query.mock.calls[0][1] as unknown[];
    expect(params.slice(0, 3)).toEqual(["staff.password_changed", "ok", "employee"]);
    expect(params[7]).toBe(ID); // related_id
    expect(params[9]).toBeNull(); // no detail
    expect(params[10]).toBe("cle1::abc-123");
    expect(params[11]).toBe(ID); // actor_user_id
    const text = JSON.stringify(query.mock.calls);
    for (const leaked of ["ana@clinica.co", VALUES.currentPassword, VALUES.newPassword, "203.0.113.9"]) expect(text).not.toContain(leaked);
  });

  it("trims what reaches the service, as the login does", async () => {
    await submit({ currentPassword: " temporal-1 ", newPassword: " una frase larga y mía ", confirmPassword: "una frase larga y mía" });
    expect(changeStaffPassword).toHaveBeenCalledWith(PERSON, "temporal-1", "una frase larga y mía");
  });
});

describe("changePasswordAction — refusals", () => {
  it("an invalid form answers its first message without touching the limiter", async () => {
    expect(await submit({ ...VALUES, newPassword: "corta", confirmPassword: "corta" })).toEqual({
      error: "La contraseña nueva debe tener al menos 10 caracteres",
    });
    expect(reserve).not.toHaveBeenCalled();
  });

  it("a session gone meanwhile ⇒ /login", async () => {
    const action = await changeAction();
    verifySession.mockResolvedValue(null);
    await expect(action(VALUES)).rejects.toMatchObject({ digest: "NEXT_REDIRECT;/login" });
    expect(changeStaffPassword).not.toHaveBeenCalled();
  });

  it("staff_users unreadable while checking the session ⇒ store_unavailable message", async () => {
    const action = await changeAction();
    verifySession.mockRejectedValue(new StaffUserStoreError("timeout", "x"));
    expect(await action(VALUES)).toEqual({ error: authErrorToSpanish("store_unavailable") });
  });

  it("locked out by the login limiter ⇒ its message, the current password is never checked", async () => {
    reserve.mockResolvedValue({ allowed: false, retryAfterSeconds: 15 * 60 });
    expect(await submit()).toEqual({ error: "Demasiados intentos fallidos. Espere 15 minutos e intente nuevamente." });
    expect(changeStaffPassword).not.toHaveBeenCalled();
  });

  it("a wrong current password stays counted (no release) and sets no cookie", async () => {
    changeStaffPassword.mockRejectedValue(new AuthError("invalid_current_password"));
    expect(await submit()).toEqual({ error: authErrorToSpanish("invalid_current_password") });
    expect(release).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
    await runAfterTasks();
    expect(query).not.toHaveBeenCalled();
  });

  it.each(["password_equals_email", "session_changed", "store_unavailable"])("%s ⇒ its message and the attempt is returned", async (code) => {
    changeStaffPassword.mockRejectedValue(new AuthError(code));
    expect(await submit()).toEqual({ error: authErrorToSpanish(code) });
    expect(release).toHaveBeenCalledWith(RESERVATION, "not_checked");
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it("an unexpected error keeps the count and answers the generic message", async () => {
    changeStaffPassword.mockRejectedValue(new Error("boom"));
    expect(await submit()).toEqual({ error: authErrorToSpanish("default") });
    expect(release).not.toHaveBeenCalled();
  });
});
