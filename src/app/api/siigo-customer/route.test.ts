import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

/** Plan V · V4.3 — `POST /api/siigo-customer`: lectura de UN tercero en Siigo; 0 escrituras. Siigo se simula. */

const { siigo } = vi.hoisted(() => ({
  siigo: { reply: undefined as unknown, fail: false, auth: false, paths: [] as string[] },
}));
vi.mock("@/services/siigoAuth", () => ({
  SiigoAuthError: class extends Error {},
  getSiigoAccessToken: vi.fn(async () => {
    if (siigo.auth) throw new Error("auth");
    return { accessToken: "tok", partnerId: "partner" };
  }),
}));
vi.mock("@/services/siigoLiveMatch", () => ({
  siigoGet: () => async (path: string) => {
    siigo.paths.push(path);
    if (siigo.fail) throw new Error("siigo down");
    return siigo.reply;
  },
}));

import { POST } from "./route";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, anonymousRequest, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

const URL_BASE = "http://localhost/api/siigo-customer";
let employee: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  employee = await issueSessionCookie(EMPLOYEE_SESSION);
});
beforeEach(() => {
  siigo.reply = { results: [] };
  siigo.fail = false;
  siigo.auth = false;
  siigo.paths = [];
});
const post = (body: unknown, c: string | null = employee) => {
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) };
  return POST(c ? requestWithCookie(URL_BASE, c, init) : anonymousRequest(URL_BASE, init));
};

describe("POST /api/siigo-customer", () => {
  it("sin sesión ⇒ 401 y no llama a Siigo", async () => {
    expect((await post({ identification: "1012345600", isNit: false }, null)).status).toBe(401);
    expect(siigo.paths).toEqual([]);
  });

  it.each([
    ["sin documento", { isNit: false }],
    ["documento vacío", { identification: " ", isNit: false }],
    ["NIT mal escrito", { identification: "abc", isNit: true }],
    ["consumidor final", { identification: "222222222222", isNit: false }],
    ["isNit no booleano", { identification: "1", isNit: "si" }],
    ["no es JSON", "{"],
  ])("%s ⇒ 400 en español, sin llamar a Siigo", async (_n, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toMatch(/documento/i);
    expect(siigo.paths).toEqual([]);
  });

  it("no existe ⇒ not_found", async () => {
    const res = await post({ identification: "1012345600", isNit: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "not_found" });
    expect(siigo.paths).toEqual(["/v1/customers?identification=1012345600&branch_office=0"]);
  });

  it("existe ⇒ found con nombre y correos; un NIT se consulta sin DV", async () => {
    siigo.reply = { results: [{ name: ["Clínica", "Vet"], contacts: [{ email: "a@b.co" }] }] };
    const res = await post({ identification: "900123456-8", isNit: true });
    expect(await res.json()).toEqual({ status: "found", name: "Clínica Vet", emails: ["a@b.co"] });
    expect(siigo.paths).toEqual(["/v1/customers?identification=900123456&branch_office=0"]);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it.each([
    ["Siigo caído", () => { siigo.fail = true; }],
    ["respuesta ilegible", () => { siigo.reply = { nope: 1 }; }],
    ["no autentica", () => { siigo.auth = true; }],
  ])("%s ⇒ 503 en español, nunca «no existe»", async (_n, setup) => {
    setup();
    const res = await post({ identification: "1012345600", isNit: false });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe("siigo_customer_unavailable");
    expect(body.error.message).toMatch(/Siigo/);
  });
});
