"use client";

import { useEffect, useId, useRef, useState } from "react";
import { type LucideIcon, CircleHelp, Home, KeyRound, List, LogOut, Menu, Monitor, Settings, User, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/actions";
import { EmissionModeBadge, EmissionModeStrip, modeBarClass, useEmissionModeTag } from "@/components/EmissionModeTag";
import { buttonClasses } from "@/components/ui/Button";
import { SessionUserBadge } from "@/components/SessionUserBadge";
import { readSessionLabel, type SessionLabel } from "@/mappers/sessionLabel";
import { navHrefsFor, readRoleCookie, type RoleCookie } from "@/mappers/roleCookie";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Credenciales y Catálogo se usan desde un computador o una tablet: el menú del celular no los dibuja. */
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Inicio", icon: Home },
  { href: "/settings", label: "Ajustes", icon: Settings },
  { href: "/settings/credentials", label: "Credenciales", icon: KeyRound, adminOnly: true },
  { href: "/settings/mapping", label: "Catálogo", icon: List, adminOnly: true },
  { href: "/settings/profile", label: "Mi perfil", icon: User },
  { href: "/ayuda", label: "Ayuda", icon: CircleHelp },
];

const linkClasses = (active: boolean) =>
  `inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-semibold transition-colors ${active ? "bg-info-bg text-clinical-blue" : "text-muted hover:bg-cool-grey hover:text-slate-text"}`;

const menuLinkClasses = (active: boolean) =>
  `h-11 items-center gap-2.5 rounded-md px-3 text-[15px] font-semibold ${active ? "bg-info-bg text-clinical-blue" : "text-slate-text hover:bg-cool-grey"}`;


/**
 * Clinical-nav bar used by the dashboard and settings pages.
 * Highlights the active route (aria-current); server-confirmed emission mode + logout on the right,
 * and a strip under the bar when the mode is Pruebas / unconfirmed (Q-09).
 * Links by role (`navHrefsFor`, from the vet_role cookie): reception loses the admin ones and the «Mapeo» role
 * sees only Catálogo, Mi perfil and Ayuda; proxy.ts enforces the real guard.
 */
export function NavBar() {
  const pathname = usePathname();
  const [role, setRole] = useState<RoleCookie | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sessionLabel, setSessionLabel] = useState<SessionLabel | null>(null);
  const menuId = useId();
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setRole(readRoleCookie(document.cookie));
    setSessionLabel(readSessionLabel(document.cookie));
  }, []);
  const modeTag = useEmissionModeTag();
  const hrefs = navHrefsFor(role);
  const items = NAV_ITEMS.filter((item) => hrefs.includes(item.href));

  // T16 (16.3): el menú se cierra al navegar.
  useEffect(() => setMenuOpen(false), [pathname]);

  // Esc y clic fuera cierran; con Esc el foco vuelve al botón.
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      buttonRef.current?.focus();
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [menuOpen]);

  return (
    <>
      <header className={`relative flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-grid-line bg-pure-white px-4 ${modeBarClass(modeTag)}`}>
        <div className="flex items-center gap-1">
          <span className="mr-3 whitespace-nowrap text-[15px] font-bold text-clinical-blue">
            <span className="sm:hidden">38 Plus</span>
            <span className="hidden sm:inline">Facturación · 38 Plus</span>
          </span>
          <nav aria-label="Principal" className="hidden gap-1 lg:flex">
            {items.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link key={href} href={href} aria-current={active ? "page" : undefined} className={linkClasses(active)}>
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-3">
          {modeTag && <EmissionModeBadge tag={modeTag} compact />}
          <SessionUserBadge label={sessionLabel} className="hidden max-w-[220px] md:inline-flex" />
          <form action={logoutAction} className="hidden lg:block">
            <button type="submit" className={`${buttonClasses({ variant: "secondary", size: "sm" })} whitespace-nowrap`}>
              <LogOut className="h-4 w-4" aria-hidden="true" /> Cerrar sesión
            </button>
          </form>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((open) => !open)}
            className={`${buttonClasses({ variant: "secondary", size: "lg" })} whitespace-nowrap lg:hidden`}
          >
            {menuOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />} Menú
          </button>
        </div>
        {menuOpen && (
          <div
            ref={menuRef}
            id={menuId}
            className="absolute right-3 top-[calc(100%+4px)] z-50 flex w-[280px] max-w-[calc(100%-1.5rem)] flex-col rounded-md border border-input-border bg-pure-white p-1.5 shadow-[0_12px_32px_rgba(15,23,42,0.18)] lg:hidden"
          >
            <SessionUserBadge label={sessionLabel} className="px-3 py-2 text-sm" />
            <nav aria-label="Principal (menú)" className="flex flex-col">
              {items.map(({ href, label, icon: Icon, adminOnly }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`${menuLinkClasses(active)} ${adminOnly ? "hidden sm:flex" : "flex"}`}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    {label}
                  </Link>
                );
              })}
            </nav>
            {(role === "admin" || role === "mapper") && (
              <p className="flex items-start gap-1.5 px-3 py-1.5 text-xs text-muted sm:hidden">
                <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Credenciales y Catálogo se usan desde un computador o una tablet.
              </p>
            )}
            <hr className="my-1.5 border-grid-line" />
            <form action={logoutAction}>
              <button type="submit" className={`${menuLinkClasses(false)} flex w-full`}>
                <LogOut className="h-[18px] w-[18px]" aria-hidden="true" /> Cerrar sesión
              </button>
            </form>
          </div>
        )}
      </header>
      <EmissionModeStrip tag={modeTag} />
    </>
  );
}
