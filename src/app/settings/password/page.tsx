import Link from "next/link";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft, Info, LogOut } from "lucide-react";
import { PasswordChangeForm } from "@/components/PasswordChangeForm";
import { logoutAction } from "@/app/actions";
import { authErrorToSpanish, lockoutMessage, passwordChangeSchema, type PasswordChangeFormValues } from "@/mappers/auth";
import { describePasswordChanged } from "@/mappers/auditEvent";
import { AuthError, StaffUserStoreError, changeStaffPassword, sessionUserId, verifySession } from "@/services/auth";
import { releaseLoginAttempt, reserveLoginAttempt } from "@/services/loginRateLimitStore";
import { clientIpKey } from "@/services/clientIp";
import { writeAuditEvent } from "@/services/auditLog";
import { schedule } from "@/services/withAudit";
import { SESSION_COOKIE_NAME, createRoleCookie, createSessionCookie } from "@/services/sessionCookies";

const linkBase =
  "inline-flex items-center gap-2 rounded-md border border-grid-line bg-pure-white px-3 py-2 text-xs font-semibold text-slate-text hover:bg-cool-grey";

/** The session of the request, or `null`. A `staff_users` failure propagates (→ `error.tsx`). */
async function currentSession() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  return token ? verifySession(token) : null;
}

/**
 * T8 (8.8, §13.2-E) — `/settings/password`: a person replaces their password.
 * The only page an `mcp` session reaches (`proxy.ts` redirects every other
 * page here and every API answers 403 `password_change_required`); also open
 * to anyone who wants to change it. A shared-login session (`legacy:*`) sees
 * why it cannot. No NavBar: with `mcp` its links lead back here.
 */
export default async function PasswordPage() {
  const session = await currentSession();
  if (!session) redirect("/login");
  const isPerson = sessionUserId(session) !== null;

  async function changePasswordAction(values: PasswordChangeFormValues): Promise<{ error: string | null }> {
    "use server";
    const parsed = passwordChangeSchema.safeParse(values);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? authErrorToSpanish("default") };

    let current: Awaited<ReturnType<typeof currentSession>>;
    try {
      current = await currentSession();
    } catch (err) {
      if (err instanceof StaffUserStoreError) return { error: authErrorToSpanish("store_unavailable") };
      throw err;
    }
    if (!current) redirect("/login");
    if (sessionUserId(current) === null) return { error: authErrorToSpanish("shared_login") };

    // §13.2-E: the login's limiter (same email key), counted before the
    // current password is derived — the change page is no free guessing oracle.
    const attempt = await reserveLoginAttempt(current.email, clientIpKey(await headers()));
    if (!attempt.allowed) return { error: lockoutMessage(attempt.retryAfterSeconds) };

    let result: Awaited<ReturnType<typeof changeStaffPassword>>;
    try {
      result = await changeStaffPassword(current, parsed.data.currentPassword, parsed.data.newPassword);
    } catch (error) {
      // A wrong current password stays counted (the reservation is the failure).
      // Anything else compared no password: it must not lock anyone out. An
      // unexpected error keeps the count (a derivation may have run).
      if (error instanceof AuthError && error.code !== "invalid_current_password") {
        await releaseLoginAttempt(attempt.reservation, "not_checked");
      }
      if (error instanceof AuthError) return { error: authErrorToSpanish(error.code) };
      // Never the message (it could quote input). It may come AFTER the new
      // hash was stored: then this cookie is dead and the new password works.
      console.error("[password-change] error inesperado", (error as Error)?.name ?? "desconocido");
      return { error: authErrorToSpanish("default") };
    }
    await releaseLoginAttempt(attempt.reservation, "success");
    // The old cookie no longer verifies (its `sv` carried the old hash):
    // reissue it so THIS session goes on. redirect() stays outside the try.
    (await cookies()).set(createSessionCookie(result.token));
    (await cookies()).set(createRoleCookie(result.admin));
    const vercelId = (await headers()).get("x-vercel-id");
    schedule(() => writeAuditEvent({ ...describePasswordChanged(result.admin, result.userId), vercel_id: vercelId }));
    redirect("/");
  }

  return (
    <main className="flex h-screen w-screen items-center justify-center overflow-y-auto bg-cool-grey p-4">
      <section className="w-full max-w-sm space-y-4 rounded-md border border-grid-line bg-pure-white p-5 shadow-sm">
        {!session.mcp && (
          <Link href="/settings" className={linkBase} aria-label="Volver a configuración">
            <ArrowLeft className="h-3 w-3" /> Configuración
          </Link>
        )}
        <header className="space-y-1">
          <h1 className="text-base font-semibold text-clinical-blue">Cambiar contraseña</h1>
          <p className="text-xs text-muted">
            {session.mcp
              ? "Antes de continuar, reemplace la contraseña temporal que le entregaron por una que solo usted conozca."
              : "Al cambiarla se cierran sus sesiones en otros equipos; esta sigue abierta."}
          </p>
        </header>

        {isPerson ? (
          <PasswordChangeForm email={session.email} action={changePasswordAction} />
        ) : (
          <p className="flex items-start gap-2 rounded-md border border-grid-line bg-cool-grey p-3 text-xs text-muted">
            <Info className="mt-0.5 h-3 w-3 shrink-0" />
            {authErrorToSpanish("shared_login")}
          </p>
        )}

        <form action={logoutAction}>
          <button
            type="submit"
            className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-grid-line bg-pure-white px-3 py-2 text-xs font-semibold text-slate-text hover:bg-cool-grey"
          >
            <LogOut className="h-3 w-3" /> Cerrar sesión
          </button>
        </form>
      </section>
    </main>
  );
}
