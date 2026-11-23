import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import type { ReactElement } from "react";

/**
 * Task 3.9 (docs/AUDIT_REPORT.md §7.2-A1/A5) — the login records `auth.login`
 * and aggregated `auth.login_failed` AFTER answering, without the email or
 * anything derived from it, and answers exactly the same if the writer fails.
 */

const { query, afterTasks, afterMode, authenticate, reserve, release, cookieSet, redirect } = vi.hoisted(() => ({
  query: vi.fn(),
  afterTasks: [] as Array<() => unknown>,
  afterMode: { throws: false },
  authenticate: vi.fn(),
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
  // Kept, not run: lets a test prove nothing is written before the answer.
  after: (task: () => unknown) => {
    if (afterMode.throws) throw new Error("`after` was called outside a request scope");
    afterTasks.push(task);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: cookieSet }),
  headers: async () => new Headers({ "x-vercel-id": "cle1::abc-123", "user-agent": "UA-Secret/1.0", "x-forwarded-for": "203.0.113.9" }),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/services/loginRateLimitStore", () => ({ reserveLoginAttempt: reserve, releaseLoginAttempt: release }));
vi.mock("@/services/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/auth")>()),
  authenticate,
  verifySession: async () => null,
}));

import LoginPage from "./page";
import { AuthError } from "@/services/auth";
import { authErrorToSpanish, type LoginFormValues } from "@/mappers/auth";
import { LOGIN_FAILED_WINDOW_MS, resetLoginFailureAggregator } from "@/services/auditLog";
import { RECORD_STAFF_LOGIN_SQL } from "@/services/staffUserStore";

type Action = (values: LoginFormValues) => Promise<{ error: string | null }>;

const EMAIL = "Ana.Perez@Clinica.co";
const VALUES = { email: EMAIL, password: "correct-horse-1" };
/** Everything an event must never carry: the email, its parts and the rate-limit key derived from it. */
const FORBIDDEN = [
  EMAIL, EMAIL.toLowerCase(), "ana.perez", "clinica.co", VALUES.password,
  createHash("sha256").update(EMAIL.trim().toLowerCase()).digest("hex"),
];

function findAction(node: unknown): Action | null {
  if (!node || typeof node !== "object") return null;
  const props = (node as ReactElement<{ action?: Action; children?: unknown }>).props;
  if (!props) return null;
  if (typeof props.action === "function") return props.action;
  const children = Array.isArray(props.children) ? props.children : [props.children];
  for (const child of children) {
    const found = findAction(child);
    if (found) return found;
  }
  return null;
}

async function loginAction(): Promise<Action> {
  const action = findAction(await LoginPage());
  if (!action) throw new Error("LoginForm action not found");
  return action;
}

/** Run the action and report what the user gets: the returned value or the redirect. */
async function submit(values: LoginFormValues = VALUES): Promise<unknown> {
  const action = await loginAction();
  try {
    return await action(values);
  } catch (err) {
    return { thrown: (err as { digest?: string }).digest };
  }
}

async function runAfterTasks(): Promise<void> {
  while (afterTasks.length) await afterTasks.shift()!();
}

const RESERVATION = { reservedAt: 1, keys: [] };
const granted = { allowed: true, reservation: RESERVATION };
const lockedOut = { allowed: false, retryAfterSeconds: 10 * 60 };

beforeEach(() => {
  query.mockReset();
  query.mockResolvedValue({ rowCount: 1 });
  afterTasks.length = 0;
  afterMode.throws = false;
  authenticate.mockReset();
  reserve.mockReset();
  reserve.mockResolvedValue(granted);
  release.mockReset();
  release.mockResolvedValue(undefined);
  cookieSet.mockReset();
  redirect.mockClear();
  resetLoginFailureAggregator();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function insertedParams(): unknown[][] {
  return query.mock.calls.map((c) => c[1] as unknown[]);
}

function expectNoEmail(): void {
  const text = JSON.stringify(query.mock.calls).toLowerCase();
  for (const leaked of FORBIDDEN) expect(text).not.toContain(leaked.toLowerCase());
}

describe("loginAction — auth.login (task 3.9)", () => {
  it("T8 (8.7): a person's login records their staff_users id as actor_user_id", async () => {
    const id = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
    authenticate.mockResolvedValue({ token: "t", admin: false, role: "employee", userId: id, displayName: "Ana Pérez" });
    expect(await submit()).toEqual({ thrown: "NEXT_REDIRECT;/" });
    // Both writes after the answer: the event and last_login_at.
    expect(query).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(2);
    await runAfterTasks();
    const params = insertedParams()[0];
    expect(params.slice(0, 3)).toEqual(["auth.login", "ok", "employee"]);
    expect(params[11]).toBe(id);
    expect(query.mock.calls[1][0]).toMatchObject({ text: RECORD_STAFF_LOGIN_SQL, values: [id] });
    expect(release).toHaveBeenCalledWith(RESERVATION, "success");
    expectNoEmail();
  });

  it("T8 (8.7): a failed last_login_at write is one log line, the login already answered", async () => {
    authenticate.mockResolvedValue({ token: "t", admin: false, role: "employee", userId: "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4", displayName: "Ana Pérez" });
    query.mockResolvedValueOnce({ rowCount: 1 }).mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    expect(await submit()).toEqual({ thrown: "NEXT_REDIRECT;/" });
    await runAfterTasks();
    expect(console.error).toHaveBeenCalledWith("[auth] no se pudo registrar last_login_at", "query_failed");
  });

  it("T8 (8.7): staff_users unreadable ⇒ its message, the attempt returned, no event", async () => {
    authenticate.mockRejectedValue(new AuthError("store_unavailable"));
    expect(await submit()).toEqual({ error: authErrorToSpanish("store_unavailable") });
    expect(release).toHaveBeenCalledWith(RESERVATION, "not_checked");
    await runAfterTasks();
    expect(query).not.toHaveBeenCalled();
  });

  it.each([["admin", "admin"], ["employee", "user"], ["mapper", "mapper"]] as const)("role %s → la cookie de rol dice %s (el mapper no es «user»)", async (role, value) => {
    authenticate.mockResolvedValue({ token: "t", admin: role === "admin", role, userId: "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4", displayName: "Ana Pérez" });
    await submit();
    expect(cookieSet).toHaveBeenCalledWith(expect.objectContaining({ name: "vet_role", value, httpOnly: false }));
  });

  it.each(["admin", "employee", "mapper"] as const)("role %s → after the answer, 1 auth.login with that role and the person's last_login_at", async (role) => {
    const id = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
    authenticate.mockResolvedValue({ token: "t", admin: role === "admin", role, userId: id, displayName: "Ana Pérez" });
    expect(await submit()).toEqual({ thrown: "NEXT_REDIRECT;/" });
    // Nothing is written before the response is sent.
    expect(query).not.toHaveBeenCalled();
    expect(afterTasks).toHaveLength(2);
    await runAfterTasks();
    expect(query).toHaveBeenCalledTimes(2);
    const params = insertedParams()[0];
    expect(params.slice(0, 9)).toEqual(["auth.login", "ok", role, null, null, null, null, null, null]);
    expect(JSON.parse(params[9] as string)).toEqual({ role });
    expect(params[10]).toBe("cle1::abc-123");
    expect(params[11]).toBe(id);
    expect(query.mock.calls[1][0]).toMatchObject({ text: RECORD_STAFF_LOGIN_SQL, values: [id] });
    expectNoEmail();
    const text = JSON.stringify(query.mock.calls);
    for (const leaked of ["UA-Secret", "203.0.113.9"]) expect(text).not.toContain(leaked);
  });

  it("no auth.login when the session cookie cannot be set", async () => {
    authenticate.mockResolvedValue({ token: "t", admin: false, role: "employee", displayName: "Ana Pérez" });
    cookieSet.mockImplementationOnce(() => { throw new Error("cookie"); });
    await expect((await loginAction())(VALUES)).rejects.toThrow("cookie");
    await runAfterTasks();
    expect(query).not.toHaveBeenCalled();
  });

  it("keeps the order of the login: rate-limit reset, then cookies, then redirect", async () => {
    authenticate.mockResolvedValue({ token: "t", admin: false, role: "employee", displayName: "Ana Pérez" });
    await submit();
    expect(release).toHaveBeenCalledWith(RESERVATION, "success");
    expect(cookieSet).toHaveBeenCalledTimes(3);
    expect(cookieSet).toHaveBeenCalledWith(expect.objectContaining({ name: "vet_name", value: "Ana Pérez", httpOnly: false }));
    expect(release.mock.invocationCallOrder[0]).toBeLessThan(cookieSet.mock.invocationCallOrder[0]);
    expect(cookieSet.mock.invocationCallOrder[2]).toBeLessThan(redirect.mock.invocationCallOrder[0]);
  });
});

describe("loginAction — aggregated auth.login_failed (task 3.9)", () => {
  it("invalid credentials → same answer; 1 row with code invalid_credentials once the window closes", async () => {
    vi.useFakeTimers();
    authenticate.mockRejectedValue(new AuthError("invalid_credentials"));
    expect(await submit()).toEqual({ error: authErrorToSpanish("invalid_credentials") });
    expect(reserve).toHaveBeenCalledTimes(1); // the reservation IS the recorded failure
    expect(release).not.toHaveBeenCalled();
    await runAfterTasks();
    expect(query).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query).toHaveBeenCalledTimes(1);
    const params = insertedParams()[0];
    expect(params.slice(0, 5)).toEqual(["auth.login_failed", "failed", "anonymous", null, "invalid_credentials"]);
    expect(params.slice(5, 9)).toEqual([null, null, null, null]);
    expect(JSON.parse(params[9] as string)).toEqual({ count: 1 });
    expectNoEmail();
  });

  it("an invalid form answers invalid_credentials and counts as one", async () => {
    vi.useFakeTimers();
    expect(await submit({ email: "not-an-email", password: "x" })).toEqual({ error: authErrorToSpanish("invalid_credentials") });
    expect(authenticate).not.toHaveBeenCalled();
    await runAfterTasks();
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(insertedParams()[0][4]).toBe("invalid_credentials");
    expect(JSON.stringify(query.mock.calls)).not.toContain("not-an-email");
  });

  it("locked out → same answer, no password check; the row says locked_out", async () => {
    vi.useFakeTimers();
    reserve.mockResolvedValue(lockedOut);
    const res = (await submit()) as { error: string; kind?: string };
    expect(res.error).toMatch(/^Demasiados intentos fallidos\. Espere 10 minutos/);
    expect(res.kind).toBe("locked"); // L-04: el formulario pinta ámbar, no rojo
    expect(authenticate).not.toHaveBeenCalled();
    await runAfterTasks();
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query).toHaveBeenCalledTimes(1);
    expect(insertedParams()[0][4]).toBe("locked_out");
    expectNoEmail();
  });

  it("a burst of failures with distinct emails → 1 row per minute with the count", async () => {
    vi.useFakeTimers();
    authenticate.mockRejectedValue(new AuthError("invalid_credentials"));
    for (let i = 0; i < 100; i++) await submit({ email: `x${i}@example.co`, password: "wrong-pass-1" });
    await runAfterTasks();
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query).toHaveBeenCalledTimes(1);
    expect(JSON.parse(insertedParams()[0][9] as string)).toEqual({ count: 100 });
    for (let i = 0; i < 30; i++) await submit({ email: `y${i}@example.co`, password: "wrong-pass-1" });
    await runAfterTasks();
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
    expect(query).toHaveBeenCalledTimes(2);
    expect(JSON.parse(insertedParams()[1][9] as string)).toEqual({ count: 30 });
    expect(JSON.stringify(query.mock.calls)).not.toContain("example.co");
  });

  it("an instance frozen past the window (timer never ran) writes the overdue row inside the next failure's after()", async () => {
    vi.useFakeTimers();
    authenticate.mockRejectedValue(new AuthError("invalid_credentials"));
    for (let i = 0; i < 3; i++) await submit();
    await runAfterTasks();
    // Frozen: the clock moves, the timer does not fire.
    vi.setSystemTime(Date.now() + 5 * LOGIN_FAILED_WINDOW_MS);
    expect(query).not.toHaveBeenCalled();
    await submit();
    await runAfterTasks(); // awaited by after(): the instance stays alive for the INSERT
    expect(query).toHaveBeenCalledTimes(1);
    expect(JSON.parse(insertedParams()[0][9] as string)).toEqual({ count: 3 });
  });

  it.each([["missing_credentials", new AuthError("missing_credentials")], ["unexpected error", new Error("boom")]])(
    "%s → no event (not a credential attempt)",
    async (_label, error) => {
      vi.useFakeTimers();
      authenticate.mockRejectedValue(error);
      await submit();
      expect(afterTasks).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS);
      expect(query).not.toHaveBeenCalled();
    },
  );
});

describe("loginAction — the writer never changes the login (task 3.9)", () => {
  const scenarios: Array<[string, () => void]> = [
    ["the INSERT rejects", () => query.mockRejectedValue(new Error("db down"))],
    ["the INSERT never answers", () => query.mockReturnValue(new Promise(() => undefined))],
    ["`after` is unavailable", () => { afterMode.throws = true; }],
  ];

  it.each(scenarios)("%s → every outcome answers the same", async (_label, breakWriter) => {
    const outcomes = async () => {
      authenticate.mockResolvedValueOnce({ token: "t", admin: true, role: "admin", displayName: "Ana Pérez" });
      const ok = await submit();
      authenticate.mockRejectedValueOnce(new AuthError("invalid_credentials"));
      const bad = await submit();
      reserve.mockResolvedValueOnce(lockedOut);
      const locked = await submit();
      await runAfterTasks();
      return [ok, bad, locked];
    };
    const baseline = await outcomes();
    resetLoginFailureAggregator(); // the baseline's real timer would hide the broken flush
    query.mockClear();
    breakWriter();
    vi.useFakeTimers();
    const broken = outcomes();
    await vi.advanceTimersByTimeAsync(LOGIN_FAILED_WINDOW_MS + 5_000);
    expect(await broken).toEqual(baseline);
    expect(cookieSet).toHaveBeenCalledTimes(6);
    // The broken writer was really exercised: auth.login and the aggregated failures.
    if (!afterMode.throws) expect(insertedParams().map((p) => p[0])).toEqual(["auth.login", "auth.login_failed"]);
  });
});

describe("loginAction — rate-limit reservation (task 8.5)", () => {
  it("reserves before the password check, keyed by the email and the IP (x-forwarded-for is never trusted)", async () => {
    authenticate.mockRejectedValue(new AuthError("invalid_credentials"));
    await submit();
    expect(reserve).toHaveBeenCalledWith(EMAIL, null);
    expect(reserve.mock.invocationCallOrder[0]).toBeLessThan(authenticate.mock.invocationCallOrder[0]);
  });

  it("a deployment fault gives the attempt back; an unexpected error keeps it", async () => {
    authenticate.mockRejectedValueOnce(new AuthError("missing_credentials"));
    await submit();
    expect(release).toHaveBeenCalledWith(RESERVATION, "not_checked");
    release.mockClear();
    authenticate.mockRejectedValueOnce(new Error("boom"));
    expect(await submit()).toEqual({ error: authErrorToSpanish("default") });
    expect(release).not.toHaveBeenCalled();
  });

  it("storage down (fail-open, reservation null) → the login still works", async () => {
    reserve.mockResolvedValue({ allowed: true, reservation: null });
    authenticate.mockResolvedValue({ token: "t", admin: false, role: "employee", displayName: "Ana Pérez" });
    expect(await submit()).toEqual({ thrown: "NEXT_REDIRECT;/" });
    expect(release).toHaveBeenCalledWith(null, "success");
  });

  it("locked out by any key → «Espere N minutos» rounded up, no password check", async () => {
    reserve.mockResolvedValue({ allowed: false, retryAfterSeconds: 61 });
    expect(((await submit()) as { error: string }).error).toMatch(/Espere 2 minutos/);
    reserve.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    expect(((await submit()) as { error: string }).error).toMatch(/Espere 1 minuto e/);
    expect(authenticate).not.toHaveBeenCalled();
  });
});

describe("UX11 · L-02 — volver a la pantalla donde estaba", () => {
  const withParams = async (params: { motivo?: string; volver?: string }) => {
    const action = findAction(await LoginPage({ searchParams: Promise.resolve(params) }));
    if (!action) throw new Error("LoginForm action not found");
    authenticate.mockResolvedValue({ token: "tok", admin: true, role: "admin", userId: "u1", displayName: "Ana" });
    try {
      await action(VALUES);
      return null;
    } catch (err) {
      return (err as { digest?: string }).digest;
    }
  };

  it("entra y vuelve a una ruta interna", async () => {
    expect(await withParams({ motivo: "expirada", volver: "/settings/mapping" })).toBe("NEXT_REDIRECT;/settings/mapping");
  });
  it("una ruta externa o rara se ignora: va a «/»", async () => {
    for (const volver of ["//evil.com", "https://evil.com", "/\\evil.com", "/login"]) {
      expect(await withParams({ volver }), volver).toBe("NEXT_REDIRECT;/");
    }
  });
  it("sin «volver» va a «/», como siempre", async () => {
    expect(await withParams({})).toBe("NEXT_REDIRECT;/");
  });
  it("con motivo=expirada dice por qué se pide entrar", async () => {
    const out = JSON.stringify(await LoginPage({ searchParams: Promise.resolve({ motivo: "expirada" }) }));
    expect(out).toContain("Su sesión se cerró");
    expect(out).toContain("Inicie sesión de nuevo.");
  });
});
