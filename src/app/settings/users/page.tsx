import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { UsersPanel } from "@/components/UsersPanel";
import { DesktopOnlyNotice } from "@/components/ui/DesktopOnlyNotice";
import { USERS_SUBTITLE } from "@/mappers/uxPulido";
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
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center gap-3 overflow-y-auto p-4">
        <header className="w-full max-w-[1040px]">
          <h1 className="text-lg font-semibold text-slate-text">Usuarios</h1>
          <p className="text-[13px] text-muted">{USERS_SUBTITLE}</p>
        </header>
        <DesktopOnlyNotice compact title="Se administra desde un computador">
          Usuarios y contraseñas se administran desde un computador o una tablet.
        </DesktopOnlyNotice>
        {/* U-04: la tabla no cabe en 375 px (Estado y Acciones quedaban fuera); bajo 640 px solo el aviso, como Credenciales y Catálogo. */}
        <div className="hidden w-full flex-col items-center sm:flex">
          <UsersPanel selfId={sessionUserId(payload)} />
        </div>
      </div>
    </div>
  );
}
