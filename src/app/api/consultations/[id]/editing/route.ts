import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireSession } from "@/services/routeGuard";
import { sessionUserId } from "@/services/auth";
import { withAudit } from "@/services/withAudit";
import {
  acquireEditLock,
  releaseEditLock,
  EditLockError,
  EDIT_LOCK_TTL_SECONDS,
  EDIT_LOCK_HEARTBEAT_SECONDS,
} from "@/services/editLockStore";
import { describeEditTakeover } from "@/mappers/auditEvent";
import { DEVICE_ID_PATTERN } from "@/mappers/deviceId";
import { consultationIdSchema } from "@/schemas/invoiceClaimRelease";

export const dynamic = "force-dynamic";

/**
 * Task 5.6 — soft edit lock of one consultation (`docs/AUDIT_REPORT.md` §9.2-E).
 * ADVISORY ONLY: it warns «abierta en otro puesto»; it never refuses an
 * emission. No fiscal route imports `editLockStore` (`editLockStore.test.ts`),
 * so whatever happens here — a lost heartbeat, a takeover, a 503 — the claim
 * stays the only real lock.
 *
 * - `POST` `{ takeover?: boolean }` — acquire or renew (heartbeat); `takeover`
 *   displaces another workstation's live lock. Always 200 on a database
 *   answer: `held: false` names the holder (role, name, times and `sameUser`, never its id or email).
 * - `DELETE`, or `POST ?release=1` for `navigator.sendBeacon` — release only
 *   this workstation's lock.
 *
 * The workstation is `X-Device-Id` (32 hex, `generateDeviceId`), mandatory: 400
 * when absent or malformed. `sendBeacon` cannot set headers, so a release also
 * accepts `?deviceId=` — at worst a forged one releases a lock that only warns.
 * The role is the session's (JWT), whatever the body says.
 */

const takeoverBodySchema = z.object({ takeover: z.boolean().optional() }).strict();

type Params = { params: Promise<{ id: string }> };

function refuse(status: number, code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

const UNAVAILABLE_MESSAGE = "No se pudo comprobar si otro puesto tiene abierta esta consulta.";

interface Target {
  consultationId: string;
  deviceId: string;
}

/** Session, consultation id and workstation — in that order — or the refusal. */
async function resolveTarget(
  req: NextRequest,
  props: Params,
  allowQueryDeviceId: boolean,
): Promise<{ ok: true; target: Target; admin: boolean; userId: string | null } | { ok: false; response: NextResponse }> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard;
  const { id } = await props.params;
  const parsedId = consultationIdSchema.safeParse(id);
  if (!parsedId.success) {
    return { ok: false, response: refuse(400, "invalid_consultation_id", "Identificador de consulta inválido.") };
  }
  const deviceId =
    req.headers.get("x-device-id") ?? (allowQueryDeviceId ? req.nextUrl.searchParams.get("deviceId") : null);
  if (deviceId === null || !DEVICE_ID_PATTERN.test(deviceId)) {
    return { ok: false, response: refuse(400, "invalid_device_id", "Identificador de puesto ausente o inválido.") };
  }
  return { ok: true, target: { consultationId: parsedId.data, deviceId }, admin: guard.payload.admin, userId: sessionUserId(guard.payload) };
}

/**
 * A database failure is a 503 the drawer shows as «no se pudo comprobar»; logs
 * the code only. It names the consultation: an abandoned takeover may still
 * commit, so its audit (`uncertain`) needs to know which one.
 */
function unavailable(err: unknown, consultationId: string): NextResponse {
  if (err instanceof EditLockError) console.error(`[edit-lock] no disponible: ${err.code}`);
  else console.error("[edit-lock] no disponible:", err);
  return NextResponse.json(
    { error: { code: "edit_lock_unavailable", message: UNAVAILABLE_MESSAGE }, consultationId },
    { status: 503 },
  );
}

async function release(target: Target): Promise<NextResponse> {
  try {
    const { released } = await releaseEditLock(target.consultationId, target.deviceId);
    return NextResponse.json({ released, consultationId: target.consultationId });
  } catch (err) {
    return unavailable(err, target.consultationId);
  }
}

/** An absent or empty body is `{}`: a heartbeat needs no body. */
async function readBody(req: NextRequest): Promise<unknown> {
  const text = await req.text();
  if (text.trim() === "") return {};
  return JSON.parse(text);
}

async function acquireOrRelease(req: NextRequest, props: Params): Promise<NextResponse> {
  const isRelease = req.nextUrl.searchParams.get("release") === "1";
  const resolved = await resolveTarget(req, props, isRelease);
  if (!resolved.ok) return resolved.response;
  const { target, admin, userId } = resolved;
  if (isRelease) return release(target);

  let body: z.infer<typeof takeoverBodySchema>;
  try {
    const parsed = takeoverBodySchema.safeParse(await readBody(req));
    if (!parsed.success) throw parsed.error;
    body = parsed.data;
  } catch {
    return refuse(400, "invalid_payload", "Cuerpo inválido: solo se admite { takeover?: boolean }.");
  }

  try {
    const result = await acquireEditLock({
      ...target,
      role: admin ? "admin" : "employee",
      userId,
      takeover: body.takeover === true,
    });
    const timing = { ttlSeconds: EDIT_LOCK_TTL_SECONDS, heartbeatSeconds: EDIT_LOCK_HEARTBEAT_SECONDS };
    if (result.held) {
      return NextResponse.json({
        held: true,
        consultationId: target.consultationId,
        since: result.since.toISOString(),
        until: result.until.toISOString(),
        tookOver: result.tookOver,
        ...timing,
      });
    }
    return NextResponse.json({
      held: false,
      consultationId: target.consultationId,
      holder: {
        role: result.holder.role,
        name: result.holder.name,
        since: result.holder.since.toISOString(),
        until: result.holder.until.toISOString(),
        sameUser: result.holder.sameUser,
      },
      ...timing,
    });
  } catch (err) {
    return unavailable(err, target.consultationId);
  }
}

async function releaseLock(req: NextRequest, props: Params): Promise<NextResponse> {
  const resolved = await resolveTarget(req, props, true);
  if (!resolved.ok) return resolved.response;
  return release(resolved.target);
}

/** Only a takeover that displaced someone is audited (`queue.edit_takeover`). */
export const POST = withAudit(describeEditTakeover, acquireOrRelease);
export const DELETE = releaseLock;
