import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft, ChevronRight, KeyRound, List, Lock, ShieldCheck, User, Users, type LucideIcon } from "lucide-react";
import { NavBar } from "@/components/NavBar";
import { AyudaBoton } from "@/components/AyudaBoton";
import { HealthCheckStatus } from "@/components/HealthCheckStatus";
import { BillingStartCard } from "@/components/BillingStartCard";
import { InvoiceClaimsPanel } from "@/components/InvoiceClaimsPanel";
import { HistoryRepairPanel } from "@/components/HistoryRepairPanel";
import { AnnulmentDetectorPanel } from "@/components/AnnulmentDetectorPanel";
import { StalePendingPanel } from "@/components/StalePendingPanel";
import { DianStatusPanel } from "@/components/DianStatusPanel";
import { AuditPanel } from "@/components/AuditPanel";
import { buttonClasses } from "@/components/ui/Button";
import { DesktopOnlyNotice } from "@/components/ui/DesktopOnlyNotice";
import { verifySession } from "@/services/auth";
import { PASSWORD_CHANGE_PATH } from "@/mappers/routeAuthz";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

const linkRow =
  "flex h-10 w-full items-center gap-2.5 rounded-md border border-grid-line bg-pure-white px-3 text-sm font-semibold text-slate-text transition-colors hover:bg-cool-grey";

function LinkRow({ href, icon: Icon, children }: { href: string; icon: LucideIcon; children: string }) {
  return (
    <Link href={href} className={linkRow}>
      <Icon className="h-4 w-4 text-muted" aria-hidden="true" />
      {children}
      <ChevronRight className="ml-auto h-4 w-4 text-muted" aria-hidden="true" />
    </Link>
  );
}

export const metadata = { title: "Ajustes" };

/**
 * Settings container — server component.
 * Embeds the connections status card (HealthCheckStatus) and exposes
 * clean navigation links: "Mi perfil" for everyone; "Credenciales" and "Catálogo"
 * only when the verified JWT carries admin (authoritative, unlike the
 * client-only vet_role cookie used by NavBar). Redirects to /login if
 * unauthenticated. Guarded by `proxy.ts`; this is defense-in-depth.
 */
export default async function SettingsPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySession(token) : null;
  if (!payload) redirect("/login");
  // T8 (8.8): the proxy already sends an `mcp` session there; this is the second line.
  if (payload.mcp) redirect(PASSWORD_CHANGE_PATH);
  const isAdmin = payload.admin === true;
  // T14 14.18: los paneles de administración miden 760 px; la columna entera sigue su ancho para que nada quede desalineado.
  const column = isAdmin ? "max-w-[760px]" : "max-w-md";

  return (
    <main className="flex h-screen w-screen flex-col bg-cool-grey">
      <NavBar />
      <div className="flex flex-1 flex-col items-center gap-3 overflow-y-auto p-4">
        <div className={`w-full ${column}`}>
          <Link href="/" className={buttonClasses({ variant: "secondary", size: "sm" })}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Inicio
          </Link>
        </div>

        <header className={`flex w-full items-start justify-between gap-3 ${column}`}>
          <div>
            <h1 className="text-lg font-semibold text-slate-text">Ajustes</h1>
            <p className="text-[13px] text-muted">
              {isAdmin
                ? "Conexiones con Provet y Siigo, herramientas de administración y su cuenta."
                : "Conexiones con Provet y Siigo, y su cuenta."}
            </p>
          </div>
          <AyudaBoton pantalla="conexiones" />
        </header>

        <HealthCheckStatus wide={isAdmin} />

        {/* F.4: todos ven desde cuándo se factura aquí; solo administración la cambia. */}
        <div className={`w-full ${column}`}>
          <BillingStartCard isAdmin={isAdmin} />
        </div>

        {/*
          Admin-only rescue panel. Rendered here (and not on its own route)
          because it is a rare-use safety net, not a workflow screen. The
          server-side guard is ADMIN_ONLY_RULES in proxy.ts; this
          `isAdmin` check only avoids showing an employee a panel whose every
          request would 403.
        */}
        {isAdmin && (
          <>
            <DesktopOnlyNotice compact title="Herramientas de administración">
              Estado DIAN, emisiones bloqueadas, desbloqueos y auditoría se usan desde un computador o una tablet.
            </DesktopOnlyNotice>
            {/* T16 (R-08b): bajo 640 px los paneles de administración no se muestran (los desbloqueos tienen costo fiscal). */}
            <div className="hidden w-full flex-col items-center gap-3 sm:contents">
              <div className={`flex w-full items-center justify-between gap-3 ${column}`}>
                <h2 className="text-sm font-semibold text-slate-text">Herramientas de administración</h2>
                <AyudaBoton pantalla="paneles" />
              </div>
              <DianStatusPanel />
              <InvoiceClaimsPanel />
              <HistoryRepairPanel />
              <AnnulmentDetectorPanel />
              <StalePendingPanel />
              <AuditPanel />
            </div>
          </>
        )}

        <nav aria-label="Su cuenta y administración" className={`w-full ${column} space-y-2`}>
          <LinkRow href="/settings/profile" icon={User}>Mi perfil</LinkRow>
          <LinkRow href={PASSWORD_CHANGE_PATH} icon={KeyRound}>Cambiar contraseña</LinkRow>
          {isAdmin ? (
            <>
              <LinkRow href="/settings/credentials" icon={ShieldCheck}>Credenciales</LinkRow>
              <LinkRow href="/settings/mapping" icon={List}>Catálogo</LinkRow>
              <LinkRow href="/settings/users" icon={Users}>Usuarios</LinkRow>
            </>
          ) : (
            <p className="flex items-center gap-2 rounded-md border border-grid-line bg-cool-grey px-3 py-2.5 text-[13px] text-muted">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              Credenciales, catálogo y usuarios: solo el administrador.
            </p>
          )}
        </nav>
      </div>
    </main>
  );
}
