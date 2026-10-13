import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { CheckCircle2, KeyRound, LogOut, Mail } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { logoutAction } from "@/app/actions";
import { verifySession } from "@/services/auth";
import { findStaffUserById } from "@/services/staffUserStore";
import { sessionUserId } from "@/services/sessionToken";
import { PASSWORD_CHANGE_PATH } from "@/mappers/routeAuthz";
import { SESSION_COOKIE_NAME, SESSION_TTL_SECONDS } from "@/services/sessionCookies";

// A-3: derived from the single source of truth in sessionCookies.ts instead
// of a duplicated literal, so this label can't go stale the next time the
// TTL changes (it already did once — 24h to 8h).
const SESSION_TTL_HOURS = SESSION_TTL_SECONDS / 3600;

/** Formats a unix-seconds expiry as a Colombian-localized timestamp. */
function formatExpiry(exp: number): string {
  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(exp * 1000));
}

/**
 * Profile page — server component.
 * Reads the session cookie, verifies the token, and displays the
 * authenticated employee's active shift ("Sesión de Caja Activa") plus a
 * prominent logout action. Redirects to /login if unauthenticated.
 */
export default async function ProfilePage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySession(token) : null;
  if (!payload) redirect("/login");
  // T8 (8.8): the proxy already sends an `mcp` session there; this is the second line.
  if (payload.mcp) redirect(PASSWORD_CHANGE_PATH);
  // T8 (8.14): the person's name comes from their row; shared login or a failed read ⇒ no name line (never blocks the page).
  const userId = sessionUserId(payload);
  const displayName = userId ? await findStaffUserById(userId).then((u) => u?.displayName ?? null, () => null) : null;

  return (
    <main className="flex h-screen w-screen flex-col bg-cool-grey">
      <NavBar />
      <div className="flex flex-1 items-start justify-center overflow-y-auto p-4">
        <section className="w-full max-w-sm rounded-md border border-grid-line bg-pure-white p-5 shadow-sm">
          <header className="mb-4 space-y-1">
            <h1 className="text-base font-semibold text-clinical-blue">
              Perfil
            </h1>
            <p className="text-xs text-muted">
              Estado de sesión del empleado autenticado.
            </p>
          </header>

          <div className="space-y-3">
            <div className="rounded-md border border-status-accepted-border bg-status-accepted-bg p-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-accepted-text" />
                <span className="text-sm font-semibold text-status-accepted-text">
                  Sesión de Caja Activa
                </span>
              </div>
              <p className="mt-1 text-xs text-status-accepted-text">
                Turno abierto · validez {SESSION_TTL_HOURS}h.
              </p>
            </div>

            <div className="rounded-md border border-grid-line bg-cool-grey p-3">
              <div className="flex items-center gap-2 text-xs text-muted">
                <Mail className="h-3 w-3" />
                <span className="font-medium">Operador en turno</span>
              </div>
              {displayName && (
                <p className="mt-1 text-sm font-semibold text-slate-text">{displayName}</p>
              )}
              <p className={displayName ? "text-xs text-muted" : "mt-1 text-sm font-semibold text-slate-text"}>
                {payload.email}
              </p>
              <p className="mt-2 text-xs text-muted">
                Vence: {formatExpiry(payload.exp)}
              </p>
            </div>

            <form action={logoutAction}>
              <button
                type="submit"
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-clinical-blue px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-clinical-blue-hover active:bg-clinical-blue-active"
              >
                <LogOut className="h-4 w-4" />
                Cerrar Sesión
              </button>
            </form>

            {/*
              A-3, decisión §8.3 del diseño: TEXTO, no un botón.
              "Cerrar todas las sesiones" como acción dentro de la app exigiría
              estado persistido y una lectura a Postgres en la frontera de
              autorización, en cada request. Y no resolvería el incidente real:
              el personal comparte credencial por rol, así que si se pierde un
              equipo con sesión abierta lo comprometido es la contraseña, no la
              sesión — matar sesiones sin rotar deja al atacante con una
              contraseña que funciona. Rotar el hash y redesplegar SÍ revoca
              todas las sesiones de ese rol, al instante y sin tocar al otro
              rol. Este bloque explica ese procedimiento en vez de ofrecer un
              botón más débil que lo aparenta.
            */}
            <div className="rounded-md border border-grid-line bg-cool-grey p-3">
              <div className="flex items-center gap-2 text-xs text-muted">
                <KeyRound className="h-3 w-3" />
                <span className="font-medium">Cerrar todas las sesiones</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                Este botón cierra únicamente <strong>este</strong> dispositivo. Para
                expulsar a todos los dispositivos de un rol —por ejemplo si se
                extravía un equipo— hay que rotar la contraseña de ese rol en
                Vercel (<code className="font-mono">ADMIN_PASSWORD_HASH</code> o{" "}
                <code className="font-mono">EMPLOYEE_PASSWORD_HASH</code>) y{" "}
                <strong>redesplegar</strong>. Al redesplegar, todas las sesiones
                de ese rol quedan revocadas de inmediato; el otro rol no se ve
                afectado. Sin redesplegar, el cambio no surte efecto.
              </p>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}