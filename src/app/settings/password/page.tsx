import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { LogOut, User } from "lucide-react";
import { buttonClasses } from "@/components/ui/Button";
import { PasswordChangeForm } from "@/components/PasswordChangeForm";
import { logoutAction } from "@/app/actions";
import { authErrorToSpanish, lockoutMessage, passwordChangeSchema, type PasswordChangeFormValues } from "@/mappers/auth";
import { describePasswordChanged } from "@/mappers/auditEvent";
import { AuthError, StaffUserStoreError, changeStaffPassword, verifySession } from "@/services/auth";
import { releaseLoginAttempt, reserveLoginAttempt } from "@/services/loginRateLimitStore";
import { findStaffUserById } from "@/services/staffUserStore";
import { sessionUserId } from "@/services/sessionToken";
import { clientIpKey } from "@/services/clientIp";
import { writeAuditEvent } from "@/services/auditLog";
import { schedule } from "@/services/withAudit";
import { SESSION_COOKIE_NAME, createNameCookie, createRoleCookie, createSessionCookie } from "@/services/sessionCookies";

/** The session of the request, or `null`. A `staff_users` failure propagates (→ `error.tsx`). */
async function currentSession() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  return token ? verifySession(token) : null;
}

export const metadata = { title: "Cambiar contraseña" };

/**
 * T8 (8.8, §13.2-E) — `/settings/password`: a person replaces their password.
 * The only page an `mcp` session reaches (`proxy.ts` redirects every other
 * page here and every API answers 403 `password_change_required`); also open
 * to anyone who wants to change it. No NavBar: with `mcp` its links lead back
 * here.
 */
export default async function PasswordPage() {
  const session = await currentSession();
  if (!session) redirect("/login");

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
    (await cookies()).set(createNameCookie(result.displayName));
    const vercelId = (await headers()).get("x-vercel-id");
    schedule(() => writeAuditEvent({ ...describePasswordChanged(result.admin, result.userId), vercel_id: vercelId }));
    // L-10: señal para el aviso «Contraseña cambiada» en el Inicio.
    redirect("/?aviso=clave");
  }

  // L-08: con quién se entró (PC compartido). Un fallo de lectura solo quita el nombre.
  const displayName = session.mcp ? await findStaffUserById(sessionUserId(session)).then((u) => u?.displayName ?? null, () => null) : null;

  // P-01: con la contraseña temporal (mcp) la página va sola, sin barra ni menú (sus enlaces llevarían de vuelta aquí).
  // El cambio voluntario va dentro del marco de Ajustes (lo pone el layout): la barra trae «Cerrar sesión» y el menú, el camino de vuelta.
  const Frame = session.mcp ? "main" : "div";
  const frameClass = session.mcp
    ? "flex h-screen w-screen items-center justify-center overflow-y-auto bg-cool-grey p-4"
    : "flex min-h-0 flex-1 items-start justify-center overflow-y-auto p-4";
  return (
    <Frame className={frameClass}>
      <section className="w-full max-w-sm space-y-3.5 rounded-md border border-grid-line bg-pure-white p-5 shadow-sm">
        <header className="space-y-0.5">
          <h1 className="text-lg font-semibold text-slate-text">{session.mcp ? "Cree su contraseña" : "Cambiar contraseña"}</h1>
          <p className="text-[13px] text-muted">
            {session.mcp
              ? "Antes de continuar, reemplace la contraseña temporal que le entregaron por una que solo usted conozca."
              : "Al cambiarla se cierran sus sesiones en otros equipos; esta sigue abierta."}
          </p>
        </header>

        {session.mcp && (
          <div className="flex items-center gap-2 rounded-md border border-grid-line bg-cool-grey px-3 py-2.5 text-[13px] text-slate-text">
            <User className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            <span>
              {displayName && (
                <>
                  <b>{displayName}</b> ·{" "}
                </>
              )}
              {session.email}
            </span>
          </div>
        )}

        <PasswordChangeForm email={session.email} action={changePasswordAction} />

        {session.mcp && (
          <form action={logoutAction}>
            <button type="submit" className={buttonClasses({ variant: "secondary", block: true })}>
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Cerrar sesión
            </button>
          </form>
        )}
      </section>
    </Frame>
  );
}
