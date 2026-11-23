import { describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import { readSessionLabel } from "@/mappers/sessionLabel";
import {
  NAME_COOKIE_NAME,
  ROLE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  clearNameCookie,
  clearRoleCookie,
  clearSessionCookie,
  createNameCookie,
  createRoleCookie,
  createSessionCookie,
} from "@/services/sessionCookies";

describe("session cookie", () => {
  it("createSessionCookie applies secure flags", () => {
    const cookie = createSessionCookie("abc");
    expect(cookie.name).toBe(SESSION_COOKIE_NAME);
    expect(cookie.value).toBe("abc");
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe("strict");
    expect(cookie.path).toBe("/");
    expect(cookie.maxAge).toBe(28800); // A-3: 8h TTL, down from 24h
  });

  it("createSessionCookie secure flag toggles with NODE_ENV", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(createSessionCookie("x").secure).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    expect(createSessionCookie("x").secure).toBe(false);
    vi.unstubAllEnvs();
  });

  it("clearSessionCookie expires immediately (maxAge=0)", () => {
    const cookie = clearSessionCookie();
    expect(cookie.name).toBe(SESSION_COOKIE_NAME);
    expect(cookie.value).toBe("");
    expect(cookie.maxAge).toBe(0);
    expect(cookie.httpOnly).toBe(true);
  });
});

describe("role cookie (client-readable, UI display only)", () => {
  it("createRoleCookie maps the role to a value (the mapper is its own, never «user»)", () => {
    expect(createRoleCookie("admin").value).toBe("admin");
    expect(createRoleCookie("employee").value).toBe("user");
    expect(createRoleCookie("mapper").value).toBe("mapper");
  });

  it("createRoleCookie is non-HttpOnly and uses the role name", () => {
    const cookie = createRoleCookie("admin");
    expect(cookie.name).toBe(ROLE_COOKIE_NAME);
    expect(cookie.httpOnly).toBe(false);
    expect(cookie.sameSite).toBe("strict");
    expect(cookie.path).toBe("/");
    expect(cookie.maxAge).toBe(28800); // A-3: 8h TTL, down from 24h
  });

  it("createRoleCookie secure flag toggles with NODE_ENV", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(createRoleCookie("admin").secure).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    expect(createRoleCookie("employee").secure).toBe(false);
    vi.unstubAllEnvs();
  });

  it("clearRoleCookie expires immediately and is non-HttpOnly", () => {
    const cookie = clearRoleCookie();
    expect(cookie.name).toBe(ROLE_COOKIE_NAME);
    expect(cookie.value).toBe("");
    expect(cookie.maxAge).toBe(0);
    expect(cookie.httpOnly).toBe(false);
  });

  it("createNameCookie: legible por el navegador, sin codificar (lo hace Next) y con el TTL de la sesión", () => {
    const c = createNameCookie("Ana Pérez");
    expect(c.name).toBe(NAME_COOKIE_NAME);
    expect(c.value).toBe("Ana Pérez"); // Next codifica al escribir: codificar aquí lo dejaría doble («%25C3»)
    expect(c.httpOnly).toBe(false);
    expect(c.maxAge).toBe(28800);
  });

  it("createNameCookie recorta nombres larguísimos (el valor va en cada petición)", () => {
    expect(createNameCookie("x".repeat(500)).value.length).toBe(60);
  });

  it("clearNameCookie expira ya", () => {
    expect(clearNameCookie()).toMatchObject({ name: NAME_COOKIE_NAME, value: "", maxAge: 0, httpOnly: false });
  });

  it("ida y vuelta con el Set-Cookie real de Next: el navegador lee el nombre tal cual (acentos incluidos)", () => {
    const res = NextResponse.next();
    res.cookies.set(createNameCookie("María Ñandú"));
    const header = res.headers.get("set-cookie") ?? "";
    const sent = header.split(";")[0]; // «vet_name=…» como lo guarda el navegador
    expect(readSessionLabel(`${sent}; vet_role=user`)).toEqual({ name: "María Ñandú", role: "Recepción" });
  });
});
