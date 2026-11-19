import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AyudaBoton } from "@/components/AyudaBoton";
import { HealthCheckStatus } from "@/components/HealthCheckStatus";
import { BillingStartCard } from "@/components/BillingStartCard";
import { verifySession } from "@/services/auth";
import { PASSWORD_CHANGE_PATH } from "@/mappers/routeAuthz";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

export const metadata = { title: "Ajustes" };

/**
 * Settings «Conexiones» — server component (AJ4). Connections status card + «Inicio de la app».
 * The links to the other sections are the shared menu (`SettingsShell`); the admin panels live in
 * `/settings/tools`. `isAdmin` comes from the verified JWT (authoritative, unlike the client-only
 * vet_role cookie). Redirects to /login if unauthenticated; guarded by `proxy.ts` too.
 */
export default async function SettingsPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySession(token) : null;
  if (!payload) redirect("/login");
  // T8 (8.8): the proxy already sends an `mcp` session there; this is the second line.
  if (payload.mcp) redirect(PASSWORD_CHANGE_PATH);
  const isAdmin = payload.admin === true;
  // La tarjeta de conexiones se ensancha para administración (misma columna que antes).
  const column = isAdmin ? "max-w-[760px]" : "max-w-md";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center gap-3 overflow-y-auto p-4">
        <header className={`flex w-full items-start justify-between gap-3 ${column}`}>
          <div>
            <h1 className="text-lg font-semibold text-slate-text">Ajustes</h1>
            <p className="text-[13px] text-muted">
              Conexiones con Provet y Siigo, y desde cuándo se factura aquí.
            </p>
          </div>
          <AyudaBoton pantalla="conexiones" />
        </header>

        <HealthCheckStatus wide={isAdmin} />

        {/* F.4: todos ven desde cuándo se factura aquí; solo administración la cambia. */}
        <div className={`w-full ${column}`}>
          <BillingStartCard isAdmin={isAdmin} />
        </div>
      </div>
    </div>
  );
}
