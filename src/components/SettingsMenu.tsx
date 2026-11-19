import Link from "next/link";
import { Database, KeyRound, List, Lock, Plug, User, Users, type LucideIcon } from "lucide-react";
import { activeSection, type SettingsMenu as Menu, type SettingsSectionId } from "@/mappers/settingsNav";

const ICONS: Record<SettingsSectionId, LucideIcon> = {
  connections: Plug,
  credentials: Lock,
  catalog: List,
  users: Users,
  tools: Database,
  profile: User,
  password: KeyRound,
};

/**
 * AJ3 — menu of Ajustes: side column from 768 px, compact horizontal bar below.
 * It only lists links the role is shown (`settingsMenuFor`); it is not an access control (H-3).
 */
export function SettingsMenu({ menu, pathname }: { menu: Menu; pathname: string }) {
  const active = activeSection(pathname);
  return (
    <nav
      aria-label="Ajustes"
      className="flex shrink-0 gap-1 overflow-x-auto border-b border-grid-line bg-pure-white p-2 md:w-[200px] md:flex-col md:overflow-y-auto md:border-b-0 md:border-r"
    >
      {menu.groups.map((group) => (
        <div key={group.label} className="flex items-center gap-1 md:flex-col md:items-stretch">
          <p className="hidden px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted md:block">{group.label}</p>
          {group.items.map((item) => {
            const Icon = ICONS[item.id];
            const current = item.id === active;
            return (
              <Link
                key={item.id}
                href={item.href}
                aria-current={current ? "page" : undefined}
                className={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-md px-2.5 text-[13px] font-semibold transition-colors ${current ? "bg-info-bg text-clinical-blue" : "text-muted hover:bg-cool-grey hover:text-slate-text"}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
      {menu.note && (
        <p className="hidden items-start gap-2 rounded-md border border-grid-line bg-cool-grey px-2.5 py-2 text-xs text-muted md:mt-2 md:flex">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {menu.note}
        </p>
      )}
    </nav>
  );
}
