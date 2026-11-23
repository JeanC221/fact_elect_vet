import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

/** AJ4 — `/settings/tools`: second line of defence (the first is `ADMIN_ONLY_RULES` in `proxy.ts`). */
const { verifySession, redirect, cookieGet } = vi.hoisted(() => ({
  verifySession: vi.fn(),
  cookieGet: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${url}` });
  }),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookieGet }) }));
vi.mock("next/navigation", () => ({ redirect, usePathname: () => "/settings/tools" }));
vi.mock("@/services/auth", () => ({ verifySession }));
vi.mock("@/components/DianStatusPanel", () => ({ DianStatusPanel: () => "[DianStatusPanel]" }));
vi.mock("@/components/InvoiceClaimsPanel", () => ({ InvoiceClaimsPanel: () => "[InvoiceClaimsPanel]" }));
vi.mock("@/components/HistoryRepairPanel", () => ({ HistoryRepairPanel: () => "[HistoryRepairPanel]" }));
vi.mock("@/components/AnnulmentDetectorPanel", () => ({ AnnulmentDetectorPanel: () => "[AnnulmentDetectorPanel]" }));
vi.mock("@/components/StalePendingPanel", () => ({ StalePendingPanel: () => "[StalePendingPanel]" }));
vi.mock("@/components/AuditPanel", () => ({ AuditPanel: () => "[AuditPanel]" }));
vi.mock("@/components/AyudaBoton", () => ({ AyudaBoton: ({ pantalla }: { pantalla: string }) => `[ayuda:${pantalla}]` }));

import ToolsPage from "./page";

const render = async () => renderToStaticMarkup((await ToolsPage()) as ReactElement);

beforeEach(() => {
  verifySession.mockReset();
  redirect.mockClear();
  cookieGet.mockReturnValue({ value: "tok" });
});

describe("/settings/tools", () => {
  it("sin sesión → /login", async () => {
    cookieGet.mockReturnValue(undefined);
    await expect(render()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/login");
  });

  it("contraseña temporal (mcp) → /settings/password", async () => {
    verifySession.mockResolvedValue({ admin: true, mcp: true });
    await expect(render()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/settings/password");
  });

  it("un empleado → / (igual que /settings/users)", async () => {
    verifySession.mockResolvedValue({ admin: false });
    await expect(render()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/");
  });

  it("admin: los seis paneles en el orden de hoy, la ayuda «paneles» y el aviso bajo 640 px", async () => {
    verifySession.mockResolvedValue({ admin: true });
    const html = await render();
    const order = ["DianStatusPanel", "InvoiceClaimsPanel", "HistoryRepairPanel", "AnnulmentDetectorPanel", "StalePendingPanel", "AuditPanel"].map((n) => html.indexOf(`[${n}]`));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain("[ayuda:paneles]");
    expect(html).toContain("Herramientas de administración");
    expect(html).toContain("hidden");
  });

  it("UX11 · T-03: un índice de seis anclas y cada panel con su id", async () => {
    verifySession.mockResolvedValue({ admin: true });
    const html = await render();
    expect(html).toContain('aria-label="Secciones de Herramientas"');
    for (const [id, label] of [["herr-dian", "Estado DIAN"], ["herr-bloqueadas", "Emisiones bloqueadas"], ["herr-reparar", "Reparar historial"], ["herr-revertidas", "Revertidas"], ["herr-pendientes", "Pendientes antiguos"], ["herr-auditoria", "Auditoría"]]) {
      expect(html).toContain(`href="#${id}"`);
      expect(html).toContain(`id="${id}"`);
      expect(html).toContain(`>${label}<`);
    }
  });
});
