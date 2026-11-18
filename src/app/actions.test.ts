import { describe, it, expect, vi } from "vitest";

const { redirect, cookieSet } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;${url}` });
  }),
  cookieSet: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: cookieSet }) }));

import { logoutAction } from "./actions";

describe("logoutAction", () => {
  it("borra las cookies y va al login con el motivo «salida» (L-06: aviso «Cerró sesión»)", async () => {
    await expect(logoutAction()).rejects.toMatchObject({ digest: "NEXT_REDIRECT;/login?motivo=salida" });
    expect(cookieSet).toHaveBeenCalledTimes(3);
    expect(cookieSet).toHaveBeenCalledWith(expect.objectContaining({ name: "vet_name", value: "", maxAge: 0 }));
  });
});
