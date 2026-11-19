import { cookies } from "next/headers";
import { SettingsShell } from "@/components/SettingsShell";
import { verifySession } from "@/services/auth";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

/**
 * AJ3 — shared frame of /settings/*. The role only decides which menu links are drawn; it is not
 * an access check (`proxy.ts` ADMIN_ONLY_RULES + each page/API still are). Without a verified
 * session the children render bare and their own redirect to /login applies.
 */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? await verifySession(token) : null;
  if (!payload) return children;
  return (
    <SettingsShell session={{ role: payload.admin === true ? "admin" : "employee", mcp: payload.mcp === true }}>
      {children}
    </SettingsShell>
  );
}
