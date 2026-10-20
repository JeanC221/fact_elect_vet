"use client";

import { useEffect, useState } from "react";
import { type LucideIcon, Home, KeyRound, List, LogOut, Settings, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/actions";
import { EmissionModeBadge, EmissionModeStrip, useEmissionModeTag } from "@/components/EmissionModeTag";
import { buttonClasses } from "@/components/ui/Button";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Inicio", icon: Home },
  { href: "/settings", label: "Ajustes", icon: Settings },
  { href: "/settings/credentials", label: "Credenciales", icon: KeyRound, adminOnly: true },
  { href: "/settings/mapping", label: "Catálogo", icon: List, adminOnly: true },
  { href: "/settings/profile", label: "Mi perfil", icon: User },
];

/** Reads the client-readable vet_role cookie (UI display only — non-HttpOnly). */
function readIsAdmin(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.split("; ").some((c) => c === "vet_role=admin");
}

/**
 * Clinical-nav bar used by the dashboard and settings pages.
 * Highlights the active route (aria-current); server-confirmed emission mode + logout on the right,
 * and a strip under the bar when the mode is Pruebas / unconfirmed (Q-09).
 * Admin-only links (Credenciales, Catálogo) are hidden for non-admins
 * based on the vet_role cookie; proxy.ts enforces the real guard.
 */
export function NavBar() {
  const pathname = usePathname();
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => setIsAdmin(readIsAdmin()), []);
  const modeTag = useEmissionModeTag();

  return (
    <>
      <header className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-grid-line bg-pure-white px-4">
        <div className="flex items-center gap-1">
          <span className="mr-3 whitespace-nowrap text-[15px] font-bold text-clinical-blue">Facturación · 38 Plus</span>
          <nav aria-label="Principal" className="flex gap-1">
            {NAV_ITEMS.filter((item) => !item.adminOnly || isAdmin).map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold transition-colors ${active ? "bg-info-bg text-clinical-blue" : "text-muted hover:bg-cool-grey hover:text-slate-text"}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          {modeTag && <EmissionModeBadge tag={modeTag} />}
          <form action={logoutAction}>
            <button type="submit" className={buttonClasses({ variant: "secondary", size: "sm" })}>
              <LogOut className="h-4 w-4" aria-hidden="true" /> Cerrar sesión
            </button>
          </form>
        </div>
      </header>
      <EmissionModeStrip tag={modeTag} />
    </>
  );
}
