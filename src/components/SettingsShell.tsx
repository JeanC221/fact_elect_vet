"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { NavBar } from "@/components/NavBar";
import { SettingsMenu } from "@/components/SettingsMenu";
import { settingsMenuFor } from "@/mappers/settingsNav";

/**
 * AJ3 — the one frame of /settings/*: a single NavBar, the section menu and the content area.
 * A temporary-password (`mcp`) session is rendered bare (H-4): its NavBar and menu links would lead
 * back to `/settings/password`, so that page draws its own frame. A voluntary change (no `mcp`) gets
 * the same frame as every other section (UX11 · P-01).
 * The session only says which links to show; access stays in `proxy.ts` + `requireAdmin` (H-3).
 */
export function SettingsShell({ session, children }: { session: { role: string | null; mcp: boolean }; children: ReactNode }) {
  const pathname = usePathname();
  if (session.mcp) return <>{children}</>;
  const menu = settingsMenuFor(session);
  return (
    <main className="flex h-screen w-screen flex-col bg-cool-grey">
      <NavBar />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <SettingsMenu menu={menu} pathname={pathname} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </main>
  );
}
