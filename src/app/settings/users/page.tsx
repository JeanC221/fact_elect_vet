import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { UsersPanel } from "@/components/UsersPanel";
import { buttonClasses } from "@/components/ui/Button";
import { verifySession } from "@/services/auth";
import { sessionUserId } from "@/services/sessionToken";
import { PASSWORD_CHANGE_PATH } from "@/mappers/routeAuthz";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

export const metadata = { title: "Usuarios" };

/**
 * U3 — staff accounts (`docs/PLAN_USUARIOS_PANEL.md`). Server component, admin only: `proxy.ts`
 * (`ADMIN_ONLY_RULES`) already redirects an employee; this is the second line, and the API behind
 * it (`/api/settings/users`) is guarded again. `selfId` only lets the table mark «(usted)».
 */
export default async function UsersPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySession(token) : null;
  if (!payload) redirect("/login");
  if (payload.mcp) redirect(PASSWORD_CHANGE_PATH);
  if (payload.admin !== true) redirect("/");

  return (
    <main className="flex h-screen w-screen flex-col bg-cool-grey">
      <NavBar />
      <div className="flex flex-1 flex-col items-center gap-3 overflow-y-auto p-4">
        <div className="w-full max-w-[1040px]">
          <Link href="/settings" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Ajustes
          </Link>
        </div>
        <header className="w-full max-w-[1040px]">
          <h1 className="text-lg font-semibold text-slate-text">Usuarios</h1>
          <p className="text-[13px] text-muted">Cree cuentas, restablezca contraseñas y desactive o reactive al equipo, sin terminal.</p>
        </header>
        <UsersPanel selfId={sessionUserId(payload)} />
      </div>
    </main>
  );
}
