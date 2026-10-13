import { after } from "next/server";
import type { NextRequest } from "next/server";
import { StaffUserStoreError, sessionUserId, verifySession } from "@/services/auth";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";
import { writeAuditEvent } from "@/services/auditLog";
import type { AuditActorRole, AuditDescriber } from "@/mappers/auditEvent";

/**
 * Audit envelope (task 3.3, docs/AUDIT_REPORT.md §7.2-A7/A8).
 *
 * The handler runs unchanged and its response is returned as the SAME object.
 * The event is built from copies (`req.clone()` before, `res.clone()` after)
 * and written with `after()` — once the response is sent, outside any
 * transaction — so an audit `INSERT` can never roll back a claim. Every audit
 * step is inside a try/catch: nothing here can change, delay or fail a fiscal
 * response. A handler exception is recorded as `uncertain` and rethrown as is.
 */
export function withAudit<A extends unknown[], R extends Response>(
  describe: AuditDescriber,
  handler: (req: NextRequest, ...args: A) => Promise<R>,
): (req: NextRequest, ...args: A) => Promise<R> {
  return async (req, ...args) => {
    const requestCopy = cloneQuietly(req);
    // Started now, not awaited: the actor is the session's as the request began
    // (one that expires during a 280 s emission still gets its event).
    const actor = resolveActor(req);
    let res: R;
    try {
      res = await handler(req, ...args);
    } catch (err) {
      schedule(() => record(describe, req, actor, requestCopy, null, null));
      throw err;
    }
    const responseCopy = cloneQuietly(res);
    schedule(() => record(describe, req, actor, requestCopy, res.status, responseCopy));
    return res;
  };
}

function cloneQuietly(r: Request | Response): Request | Response | null {
  try {
    return r.clone();
  } catch {
    return null; // body already used: the event is described without it
  }
}

/** `after()` throws outside a request scope (tests, scripts): then run detached. Also used by the login (3.9). */
export function schedule(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task();
  }
}

async function readJson(copy: Request | Response | null): Promise<unknown> {
  if (!copy) return undefined;
  try {
    return await copy.json();
  } catch {
    return undefined;
  }
}

/** The URL's query (task 3.5: a `DELETE` carries its target there, not in a body). */
function queryOf(req: NextRequest): Record<string, string> {
  // No prototype: a `__proto__`/`constructor` key is just a key.
  const query: Record<string, string> = Object.create(null);
  // First value per key: what a route's `searchParams.get()` acted on.
  for (const [key, value] of req.nextUrl.searchParams) {
    if (!Object.prototype.hasOwnProperty.call(query, key)) query[key] = value;
  }
  return query;
}

/** Who acted: the session's role and, for a person (not the shared login), their `staff_users.id` (T8, 8.12). */
interface AuditActor {
  role: AuditActorRole;
  userId: string | null;
}

const ANONYMOUS: AuditActor = { role: "anonymous", userId: null };

/** Never rejects: a session that cannot be verified is `anonymous`. */
async function resolveActor(req: NextRequest): Promise<AuditActor> {
  try {
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    const session = token ? await verifySession(token) : null;
    if (!session) return ANONYMOUS;
    return { role: session.admin ? "admin" : "employee", userId: sessionUserId(session) };
  } catch (err) {
    // T8 (8.6): started together with the route, so it shares the guard's
    // `staff_users` read; if that read failed the guard answered 503 and
    // nothing happened. Logged anyway, so a dropped event is never silent.
    if (err instanceof StaffUserStoreError) {
      console.error("[audit] sesión no verificable (staff_users); evento omitido", { code: err.code });
    }
    return ANONYMOUS;
  }
}

/** Never rejects: a failure logs the event name only (no data). */
async function record(
  describe: AuditDescriber,
  req: NextRequest,
  actorPromise: Promise<AuditActor>,
  requestCopy: Request | Response | null,
  status: number | null,
  responseCopy: Request | Response | null,
): Promise<void> {
  let event = "desconocido";
  try {
    const { role, userId } = await actorPromise;
    // Every wrapped route sits behind requireSession/requireAdmin: without a
    // session the guard refused it before anything happened, and recording it
    // would let anyone fill the table (§7.2-A5).
    if (role === "anonymous") return;
    const described = describe({
      request: await readJson(requestCopy),
      query: queryOf(req),
      status,
      response: await readJson(responseCopy),
    });
    if (!described) return;
    event = described.event;
    // Role and id always come from the session; whatever the describer set is overwritten.
    await writeAuditEvent({ ...described, actor_role: role, actor_user_id: userId, vercel_id: req.headers.get("x-vercel-id") });
  } catch {
    console.error("[audit] no se pudo construir el evento", event);
  }
}
