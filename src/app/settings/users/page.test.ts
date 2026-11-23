import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

/** UX11 · U-04 — `/settings/users` en el celular: aviso «desde un computador», no la tabla recortada. */
const { verifySession, cookieGet } = vi.hoisted(() => ({ verifySession: vi.fn(), cookieGet: vi.fn() }));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: cookieGet }) }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`NEXT_REDIRECT;${url}`); } }));
vi.mock("@/services/auth", () => ({ verifySession }));
vi.mock("@/services/sessionToken", () => ({ sessionUserId: () => "u1" }));
vi.mock("@/components/UsersPanel", () => ({ UsersPanel: () => "[UsersPanel]" }));

import UsersPage from "./page";

beforeEach(() => {
  verifySession.mockResolvedValue({ admin: true });
  cookieGet.mockReturnValue({ value: "tok" });
});

describe("/settings/users · U-04", () => {
  it("bajo 640 px solo el aviso; el panel va en un contenedor `hidden sm:flex`", async () => {
    const html = renderToStaticMarkup((await UsersPage()) as ReactElement);
    expect(html).toContain("Usuarios y contraseñas se administran desde un computador o una tablet.");
    expect(html).toMatch(/class="hidden[^"]*sm:flex[^"]*"><!-- -->\[UsersPanel\]|class="hidden[^"]*sm:flex[^"]*">\[UsersPanel\]/);
  });
});
