import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import Image from "next/image";
import { CheckCircle2, Info } from "lucide-react";
import logo from "@/assets/logo-38plus.png";
import { LoginForm, type LoginActionResult } from "@/components/LoginForm";
import { Alert } from "@/components/ui/Alert";
import { loginFormSchema, authErrorToSpanish, lockoutMessage, type LoginFormValues } from "@/mappers/auth";
import { AuthError, StaffUserStoreError, authenticate, recordLogin, verifySession } from "@/services/auth";
import type { SessionRole } from "@/services/jwt";
import { releaseLoginAttempt, reserveLoginAttempt } from "@/services/loginRateLimitStore";
import { clientIpKey } from "@/services/clientIp";
import { SESSION_AGAIN_HINT, SESSION_CLOSED_TITLE } from "@/mappers/uxPulido";
import { safeReturnPath } from "@/mappers/uxMovil";
import { describeLogin } from "@/mappers/auditEvent";
import { recordLoginFailure, writeAuditEvent } from "@/services/auditLog";
import { schedule } from "@/services/withAudit";
import {
  SESSION_COOKIE_NAME,
  createNameCookie,
  createRoleCookie,
  createSessionCookie,
} from "@/services/sessionCookies";

export const metadata = { title: "Iniciar sesión" };

export default async function LoginPage({ searchParams }: { searchParams?: Promise<{ motivo?: string | string[]; volver?: string | string[] }> } = {}) {
  const params = await searchParams;
  const loggedOut = params?.motivo === "salida";
  const expired = params?.motivo === "expirada";
  // L-02: tras vencer la sesión se vuelve a la pantalla donde estaba (solo rutas internas; `safeReturnPath`).
  const back = expired ? safeReturnPath(params?.volver) : null;
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  // A session that cannot be checked right now (staff_users down) is not sent
  // to "/": the form shows instead. Any other error is a bug and propagates.
  const signedIn = token
    ? await verifySession(token).catch((err: unknown) => {
        if (err instanceof StaffUserStoreError) return null;
        throw err;
      })
    : null;
  if (signedIn) {
    redirect(back ?? "/");
  }

  async function loginAction(values: LoginFormValues): Promise<LoginActionResult> {
    "use server";
    // Audit (task 3.9, §7.2-A5/A8): scheduled with after(), so it never changes
    // what the login answers nor when; neither task can throw. Failures are
    // aggregated per instance — anyone can send them.
    const parsed = loginFormSchema.safeParse(values);
    if (!parsed.success) {
      schedule(() => recordLoginFailure("invalid_credentials"));
      return { error: authErrorToSpanish("invalid_credentials") };
    }

    // Task 8.5: counted BEFORE the password is derived (atomic, per email and per IP).
    const attempt = await reserveLoginAttempt(parsed.data.email, clientIpKey(await headers()));
    if (!attempt.allowed) {
      schedule(() => recordLoginFailure("locked_out"));
      return { error: lockoutMessage(attempt.retryAfterSeconds), kind: "locked" };
    }

    let sessionToken: string;
    let role: SessionRole;
    let userId: string;
    let displayName: string;
    try {
      const result = await authenticate(parsed.data.email, parsed.data.password);
      sessionToken = result.token;
      role = result.role;
      userId = result.userId;
      displayName = result.displayName;
    } catch (error) {
      if (error instanceof AuthError && error.code === "invalid_credentials") {
        // The reservation already counts this failure.
        schedule(() => recordLoginFailure("invalid_credentials"));
      } else if (error instanceof AuthError) {
        // A deployment fault or `staff_users` unreadable: both answered
        // before any derivation, so it must not lock anyone out. An
        // unexpected error keeps the count (a derivation may have run).
        await releaseLoginAttempt(attempt.reservation, "not_checked");
      }
      if (error instanceof AuthError) return { error: authErrorToSpanish(error.code) };
      return { error: authErrorToSpanish("default") };
    }
    await releaseLoginAttempt(attempt.reservation, "success");
    // redirect() throws NEXT_REDIRECT — must stay outside the try/catch above.
    (await cookies()).set(createSessionCookie(sessionToken));
    (await cookies()).set(createRoleCookie(role));
    (await cookies()).set(createNameCookie(displayName));
    // Only once the session exists; after() still runs when redirect() throws.
    const vercelId = (await headers()).get("x-vercel-id");
    schedule(() => writeAuditEvent({ ...describeLogin(role, userId), vercel_id: vercelId }));
    // T8 (8.7): `last_login_at`, after answering (never throws).
    schedule(() => recordLogin(userId));
    redirect(back ?? "/");
  }

  return (
    <main className="flex h-screen w-screen items-center justify-center overflow-y-auto bg-cool-grey p-4">
      <section className="w-full max-w-[400px] space-y-4 rounded-md border border-[#CBD5E1] bg-pure-white p-7 shadow-[0_1px_2px_rgba(26,32,44,0.06),0_8px_24px_rgba(26,32,44,0.08)]">
        <header className="flex flex-col items-center gap-1 text-center">
          <Image src={logo} alt="38 Plus" width={64} height={64} priority className="mb-2 h-16 w-16 rounded-md" />
          <h1 className="text-xl font-semibold text-slate-text">Facturación · 38 Plus</h1>
          <p className="text-[13px] text-muted">Acceso solo para el personal de la clínica.</p>
        </header>
        {loggedOut && (
          <Alert tone="ok" icon={<CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Cerró sesión" />
        )}
        {expired && (
          <Alert tone="info" icon={<Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title={SESSION_CLOSED_TITLE}>
            {SESSION_AGAIN_HINT}
          </Alert>
        )}
        <LoginForm action={loginAction} />
        <p className="border-t border-grid-line pt-3 text-center text-xs text-muted">¿No puede entrar? Hable con Administración.</p>
      </section>
    </main>
  );
}
