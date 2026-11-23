import { NextRequest } from "next/server";
import { staffUserRowSchema, type StaffUser } from "@/schemas/staffUser";
import { signStaffSessionToken } from "@/services/sessionToken";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { staffRow } from "@/test/staffSession";

/**
 * Shared test fixture for building a `NextRequest` that carries (or omits) a
 * real, signed session cookie.
 *
 * Deliberately imports NOTHING from `vitest`: this file is inert at build time
 * and is excluded from the suite by `vitest.config.ts` (`include:
 * ["src/**\/*.test.ts"]`), so it is never collected as a test. It exists
 * because D0 adds a session guard to 13 route handlers, and duplicating the
 * signing harness across 11 test files would violate the reuse rule of
 * `.claude/CLAUDE.md` §Code. The harness itself is the one already proven in
 * `proxy.test.ts` — a signed JWT in a `cookie` header; only the fixture rows are
 * served from memory (below).
 *
 * Known `ts-prune` false positive: consumed only by `*.test.ts` files, so a
 * production-only reachability scan reports it as dead code. It is not.
 *
 * Callers must set `process.env.JWT_SECRET = TEST_JWT_SECRET` in `beforeAll`,
 * because signing reads the secret at call time.
 */

/** Test-only signing secret. Never a real key; ≥16 chars per `jwt.getSecret`. */
export const TEST_JWT_SECRET = "route-guard-test-secret-not-a-real-key";

/** Receptionist role: valid session, `admin: false`. */
export const EMPLOYEE_SESSION = { email: "recepcion@clinica.co", admin: false };

/** Clinic owner role: valid session, `admin: true`. */
export const ADMIN_SESSION = { email: "admin@clinica.co", admin: true };

/** Role that only maps items: valid session, `admin: false`, reaches nothing but the mapping routes. */
export const MAPPER_SESSION = { email: "mapeo@clinica.co", admin: false, role: "mapper" } as const;

/** A fixture session: `role` only for the `mapper`; without it, `admin` picks admin or employee. */
export type FixtureSession = { email: string; admin: boolean; role?: "mapper" };

/** Origin used for every fabricated request; mirrors `proxy.test.ts`. */
const TEST_ORIGIN = "https://app.local";

/**
 * T8 (8.20): the fixture sessions are PERSON tokens (`sub` = `staff_users.id`)
 * of two fixed fixture people, one per role. `verifySession` checks every
 * person token against their row, so `src/test/setup.ts` (vitest
 * `setupFiles`) answers `findStaffUserById` for exactly these two ids from
 * `fixtureStaffUser` — the ~25 handler test files need no `staff_users` mock,
 * and every other id still goes through the real store.
 */
export const FIXTURE_STAFF_IDS = Object.freeze({
  admin: "a11ce000-0000-4000-8000-0000000000ad",
  employee: "e3910e00-0000-4000-8000-0000000000e1",
  mapper: "3a99e000-0000-4000-8000-0000000000a3",
});

const FIXTURE_USERS: ReadonlyMap<string, StaffUser> = new Map(
  ([[FIXTURE_STAFF_IDS.admin, ADMIN_SESSION.email, "admin"], [FIXTURE_STAFF_IDS.employee, EMPLOYEE_SESSION.email, "employee"], [FIXTURE_STAFF_IDS.mapper, MAPPER_SESSION.email, "mapper"]] as const).map(
    ([id, email, role]) => [id, Object.freeze(staffUserRowSchema.parse(staffRow({ id, email, role, display_name: `Fixture ${role}` })))],
  ),
);

/** The fixture person behind `id`, or `undefined` for any other id. */
export function fixtureStaffUser(id: string): StaffUser | undefined {
  return FIXTURE_USERS.get(typeof id === "string" ? id.toLowerCase() : id);
}

/** Sign a person session token for the fixture person of the session's role. */
async function signTestSession(session: FixtureSession): Promise<string> {
  const user = fixtureStaffUser(FIXTURE_STAFF_IDS[session.role ?? (session.admin ? "admin" : "employee")])!;
  try {
    // The token's email is the caller's (display only; nothing authorizes on it).
    return await signStaffSessionToken({ ...user, email: session.email });
  } catch (err) {
    throw new Error(
      "sessionRequest no pudo firmar la sesión: ¿se fijó process.env.JWT_SECRET = TEST_JWT_SECRET en beforeAll?",
      { cause: err },
    );
  }
}

interface RequestInitOptions {
  /** HTTP verb. Defaults to GET. */
  method?: string;
  /** Optional JSON body; serialised and sent with `content-type: application/json`. */
  body?: unknown;
}

function buildRequest(path: string, options: RequestInitOptions, cookie?: string): NextRequest {
  const headers = new Headers();
  if (cookie) headers.set("cookie", cookie);
  const init: { method: string; headers: Headers; body?: string } = {
    method: options.method ?? "GET",
    headers,
  };
  if (options.body !== undefined) {
    headers.set("content-type", "application/json");
    init.body = JSON.stringify(options.body);
  }
  return new NextRequest(new URL(`${TEST_ORIGIN}${path}`), init);
}

/** A request with no session cookie at all — the anonymous caller. */
export function anonymousRequest(path: string, options: RequestInitOptions = {}): NextRequest {
  return buildRequest(path, options);
}

/** A request carrying a genuinely signed session cookie for `session`. */
export async function sessionRequest(
  path: string,
  session: FixtureSession,
  options: RequestInitOptions = {},
): Promise<NextRequest> {
  const token = await signTestSession(session);
  return buildRequest(path, options, `${SESSION_COOKIE_NAME}=${token}`);
}

/**
 * Sign a session and return the ready-to-set `cookie` header value.
 * Handler tests call this once in `beforeAll` and then build requests
 * synchronously with `requestWithCookie`, because their existing helpers
 * (`deleteRequest(query)`, `postRequest(body)`) are synchronous and rewriting
 * every one of them as async would change far more than D0 needs to.
 */
export async function issueSessionCookie(session: FixtureSession): Promise<string> {
  return `${SESSION_COOKIE_NAME}=${await signTestSession(session)}`;
}

/** Synchronous `NextRequest` builder for a cookie already issued above. */
export function requestWithCookie(
  url: string,
  cookie: string,
  init: RequestInit = {},
): NextRequest {
  if (!cookie) {
    throw new Error(
      "requestWithCookie recibió una cookie vacía: ¿se construyó el request en " +
        "el ámbito del módulo, antes de que beforeAll emitiera la sesión?",
    );
  }
  const headers = new Headers(init.headers);
  headers.set("cookie", cookie);
  // Only method/body/headers are forwarded on purpose: `RequestInit.signal`
  // allows null while `NextRequest` does not, and no handler test needs it.
  return new NextRequest(new URL(url), {
    method: init.method,
    body: init.body ?? undefined,
    headers,
  });
}

/** A request whose cookie is present but not a valid token — tampering case. */
export function tamperedSessionRequest(
  path: string,
  options: RequestInitOptions = {},
): NextRequest {
  return buildRequest(path, options, `${SESSION_COOKIE_NAME}=not.a.jwt`);
}
