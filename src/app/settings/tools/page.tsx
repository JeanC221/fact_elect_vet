import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AyudaBoton } from "@/components/AyudaBoton";
import { InvoiceClaimsPanel } from "@/components/InvoiceClaimsPanel";
import { HistoryRepairPanel } from "@/components/HistoryRepairPanel";
import { AnnulmentDetectorPanel } from "@/components/AnnulmentDetectorPanel";
import { StalePendingPanel } from "@/components/StalePendingPanel";
import { DianStatusPanel } from "@/components/DianStatusPanel";
import { AuditPanel } from "@/components/AuditPanel";
import { DesktopOnlyNotice } from "@/components/ui/DesktopOnlyNotice";
import { TOOLS_ANCHORS } from "@/mappers/uxMovil";
import { verifySession } from "@/services/auth";
import { PASSWORD_CHANGE_PATH } from "@/mappers/routeAuthz";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

/** En el mismo orden que `TOOLS_ANCHORS` (T-03). */
const PANELS = [DianStatusPanel, InvoiceClaimsPanel, HistoryRepairPanel, AnnulmentDetectorPanel, StalePendingPanel, AuditPanel];

export const metadata = { title: "Herramientas" };

/**
 * AJ4 — the six admin panels that used to be stacked in /settings (same order, same behaviour).
 * Admin only: `proxy.ts` (`ADMIN_ONLY_RULES`) already redirects an employee; this is the second
 * line, and every API behind the panels keeps its own `requireAdmin`.
 */
export default async function ToolsPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySession(token) : null;
  if (!payload) redirect("/login");
  if (payload.mcp) redirect(PASSWORD_CHANGE_PATH);
  if (payload.admin !== true) redirect("/");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center gap-3 overflow-y-auto p-4">
        <header className="flex w-full max-w-[760px] items-start justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-slate-text">Herramientas de administración</h1>
            <p className="text-[13px] text-muted">Estado DIAN, emisiones bloqueadas, reparaciones y auditoría.</p>
          </div>
          <AyudaBoton pantalla="paneles" />
        </header>
        <DesktopOnlyNotice compact title="Herramientas de administración">
          Estado DIAN, emisiones bloqueadas, desbloqueos y auditoría se usan desde un computador o una tablet.
        </DesktopOnlyNotice>
        <nav aria-label="Secciones de Herramientas" className="hidden w-full max-w-[760px] flex-wrap gap-x-4 gap-y-1 text-[13px] sm:flex">
          {TOOLS_ANCHORS.map((a) => <a key={a.id} href={`#${a.id}`} className="text-clinical-blue underline-offset-2 hover:underline">{a.label}</a>)}
        </nav>
        {/* T16 (R-08b): bajo 640 px los paneles no se muestran (los desbloqueos tienen costo fiscal). */}
        <div className="hidden w-full flex-col items-center gap-3 sm:contents">
          {TOOLS_ANCHORS.map((a, i) => {
            const Panel = PANELS[i];
            return <div key={a.id} id={a.id} className="flex w-full scroll-mt-4 justify-center"><Panel /></div>;
          })}
        </div>
      </div>
    </div>
  );
}
