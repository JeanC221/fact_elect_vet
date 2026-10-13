import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { loginFormSchema, authErrorToSpanish, type LoginFormValues } from "@/mappers/auth";
import { AuthError, StaffUserStoreError, authenticate, recordLogin, verifySession } from "@/services/auth";
import { releaseLoginAttempt, reserveLoginAttempt } from "@/services/loginRateLimitStore";
import { clientIpKey } from "@/services/clientIp";
import { describeLogin } from "@/mappers/auditEvent";
import { recordLoginFailure, writeAuditEvent } from "@/services/auditLog";
import { schedule } from "@/services/withAudit";
import {
  SESSION_COOKIE_NAME,
  createRoleCookie,
  createSessionCookie,
} from "@/services/sessionCookies";

export default async function LoginPage() {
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
    redirect("/");
  }

  async function loginAction(values: LoginFormValues): Promise<{ error: string | null }> {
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
      const minutes = Math.ceil(attempt.retryAfterSeconds / 60);
      schedule(() => recordLoginFailure("locked_out"));
      return { error: `Demasiados intentos fallidos. Espere ${minutes} minuto${minutes === 1 ? "" : "s"} e intente nuevamente.` };
    }

    let sessionToken: string;
    let isAdmin: boolean;
    let userId: string | null;
    try {
      const result = await authenticate(parsed.data.email, parsed.data.password);
      sessionToken = result.token;
      isAdmin = result.admin;
      userId = result.userId;
    } catch (error) {
      if (error instanceof AuthError && error.code === "invalid_credentials") {
        // The reservation already counts this failure.
        schedule(() => recordLoginFailure("invalid_credentials"));
      } else if (error instanceof AuthError) {
        // A deployment fault or `staff_users` unreadable, not a wrong
        // password: it must not lock anyone out. (Only a fingerprint that
        // cannot be derived comes after a derivation — and after a CORRECT
        // password, so it is no free guess.) An unexpected error keeps the
        // count (a derivation may have run).
        await releaseLoginAttempt(attempt.reservation, "not_checked");
      }
      if (error instanceof AuthError) return { error: authErrorToSpanish(error.code) };
      return { error: authErrorToSpanish("default") };
    }
    await releaseLoginAttempt(attempt.reservation, "success");
    // redirect() throws NEXT_REDIRECT — must stay outside the try/catch above.
    (await cookies()).set(createSessionCookie(sessionToken));
    (await cookies()).set(createRoleCookie(isAdmin));
    // Only once the session exists; after() still runs when redirect() throws.
    const vercelId = (await headers()).get("x-vercel-id");
    schedule(() => writeAuditEvent({ ...describeLogin(isAdmin, userId), vercel_id: vercelId }));
    // T8 (8.7): `last_login_at`, after answering (never throws).
    const personId = userId;
    if (personId !== null) schedule(() => recordLogin(personId));
    redirect("/");
  }

  return (
    <main className="flex h-screen w-screen items-center justify-center overflow-hidden bg-cool-grey p-4">
      <section className="w-full max-w-sm rounded-md border border-grid-line bg-pure-white p-5 shadow-sm">
        <header className="mb-4 space-y-1">
          <h1 className="text-base font-semibold text-clinical-blue">
            Facturación
          </h1>
          <p className="text-xs text-muted">Acceso restringido a personal autorizado.</p>
        </header>
        <LoginForm action={loginAction} />
      </section>
    </main>
  );
}