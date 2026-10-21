import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Clock, LogOut } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { AyudaBoton } from "@/components/AyudaBoton";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { logoutAction } from "@/app/actions";
import { verifySession } from "@/services/auth";
import { findStaffUserById } from "@/services/staffUserStore";
import { sessionUserId } from "@/services/sessionToken";
import { formatSessionExpiry } from "@/mappers/sessionExpiry";
import { PASSWORD_CHANGE_PATH } from "@/mappers/routeAuthz";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

const ROLE_LABEL = { admin: "Administrador", employee: "Recepción" } as const;

export const metadata = { title: "Mi perfil" };

/**
 * Profile page — server component.
 * Reads the session cookie, verifies the token, and displays the
 * authenticated person (name, email, role), when the session expires and the
 * logout action. Redirects to /login if unauthenticated.
 */
export default async function ProfilePage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySession(token) : null;
  if (!payload) redirect("/login");
  // T8 (8.8): the proxy already sends an `mcp` session there; this is the second line.
  if (payload.mcp) redirect(PASSWORD_CHANGE_PATH);
  // T8 (8.14): the person's name comes from their row; a failed read ⇒ no name line (never blocks the page).
  const displayName = await findStaffUserById(sessionUserId(payload)).then((u) => u?.displayName ?? null, () => null);

  return (
    <main className="flex h-screen w-screen flex-col bg-cool-grey">
      <NavBar />
      <div className="flex flex-1 items-start justify-center overflow-y-auto p-4">
        <section className="w-full max-w-sm rounded-md border border-grid-line bg-pure-white p-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="text-lg font-semibold text-slate-text">Mi perfil</h1>
              <AyudaBoton pantalla="entrar" />
            </div>

            <dl className="grid grid-cols-1 gap-x-3 gap-y-0.5 sm:grid-cols-[90px_1fr] sm:gap-y-1 text-[13px]">
              {displayName && (
                <>
                  <dt className="text-muted">Nombre</dt>
                  <dd className="font-semibold text-slate-text">{displayName}</dd>
                </>
              )}
              <dt className="text-muted">Correo</dt>
              <dd className="break-all text-slate-text">{payload.email}</dd>
              <dt className="text-muted">Rol</dt>
              <dd className="text-slate-text">{payload.admin === true ? ROLE_LABEL.admin : ROLE_LABEL.employee}</dd>
            </dl>

            <Alert tone="info" icon={<Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title={`Su sesión vence ${formatSessionExpiry(payload.exp)}`}>
              Después tendrá que entrar de nuevo; no se pierde nada ya emitido.
            </Alert>

            <form action={logoutAction}>
              <Button type="submit" variant="secondary" size="lg" block>
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Cerrar sesión en este equipo
              </Button>
            </form>

            {/*
              T8 (8.20): ya no hay credencial compartida por rol que rotar en
              Vercel. Cambiar la contraseña cierra las demás sesiones de la
              persona (§13.2-E); si se extravía un equipo, el administrador
              las cierra con `usuarios.ts cerrar-sesiones` (≤ 60 s, §13.2-C).
            */}
            <p className="text-xs text-muted">
              ¿Dejó la sesión abierta en otro equipo?{" "}
              <Link href={PASSWORD_CHANGE_PATH} className="font-semibold text-clinical-blue underline">
                Cambie su contraseña
              </Link>
              : se cierran todas las demás. Si perdió un equipo, avise al administrador.
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
