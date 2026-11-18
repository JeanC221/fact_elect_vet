"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { clearNameCookie, clearRoleCookie, clearSessionCookie } from "@/services/sessionCookies";

/**
 * Destroys the employee session cookie and redirects to the login screen.
 * Lives in a dedicated "use server" module so the client dashboard can invoke it.
 */
export async function logoutAction(): Promise<void> {
  (await cookies()).set(clearSessionCookie());
  (await cookies()).set(clearRoleCookie());
  (await cookies()).set(clearNameCookie());
  // L-06: el login sabe que fue una salida a propósito (aviso «Cerró sesión»).
  redirect("/login?motivo=salida");
}
