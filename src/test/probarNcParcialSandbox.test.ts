import { describe, expect, it, vi } from "vitest";
import {
  QUOTA,
  assertFlags,
  assertSandboxTarget,
  bogotaDate,
  buildCreditNotePayload,
  createClient,
  newIdempotencyKey,
  parseArgs,
  run,
  verdict,
  type NcArgs,
} from "../../scripts/probar-nc-parcial-sandbox";

/** NC5 — sonda de NC parcial. Solo las guardas: sandbox, cupo, sin reintentos, stamp true / mail false. */
const ENV = { SIIGO_SANDBOX_MODE: "true", SIIGO_USERNAME: "sandbox@siigoapi.com", SIIGO_ACCESS_KEY: "clave-secreta", SIIGO_PARTNER_ID: "PartnerPrueba" };
const BASE = "https://api.siigo.com";
const ARGS = ["--invoice=abc-123", "--document-type=101", "--payment-type=303", "--product=PRD-1", "--tax19=404"];
const deps = (f: typeof fetch) => ({ fetch: f, baseUrl: BASE, pauseMs: 0, sleep: async () => {}, now: () => new Date("2026-11-18T03:30:00Z") });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("probar-nc-parcial-sandbox — guarda de destino", () => {
  it("acepta solo sandbox", () => {
    expect(assertSandboxTarget(ENV, BASE).username).toBe("sandbox@siigoapi.com");
  });

  it.each([
    ["modo ausente", { ...ENV, SIIGO_SANDBOX_MODE: undefined }, BASE],
    ["modo false", { ...ENV, SIIGO_SANDBOX_MODE: "false" }, BASE],
    ["usuario de producción", { ...ENV, SIIGO_USERNAME: "contabilidad@clinica.com" }, BASE],
    ["dominio solo contenido", { ...ENV, SIIGO_USERNAME: "x@siigoapi.com.evil.co" }, BASE],
    ["otro host", ENV, "https://proxy.interno.co"],
    ["host parecido", ENV, "https://api.siigo.com.evil.co"],
    ["http", ENV, "http://api.siigo.com"],
    ["credencial faltante", { ...ENV, SIIGO_ACCESS_KEY: "" }, BASE],
  ])("rechaza: %s", (_l, env, base) => {
    expect(() => assertSandboxTarget(env, base)).toThrow(/ninguna petición/);
  });

  it("una guarda fallida no hace NINGUNA petición, en ningún modo", async () => {
    const f = vi.fn<typeof fetch>();
    for (const extra of [["--pregunta=a"], ["--pregunta=b"], ["--catalogos"]]) {
      await expect(run([...ARGS, ...extra], { ...ENV, SIIGO_USERNAME: "real@clinica.com" }, deps(f))).rejects.toThrow(/ninguna petición/);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("argumentos inválidos fallan antes de cualquier petición", async () => {
    const f = vi.fn<typeof fetch>();
    await expect(run(["--pregunta=c", ...ARGS], ENV, deps(f))).rejects.toThrow(/ninguna petición/);
    await expect(run(["--pregunta=a"], ENV, deps(f))).rejects.toThrow(/ninguna petición/);
    expect(() => parseArgs(["--pregunta=a", ...ARGS.map((x) => x.replace("abc-123", "../../v1/customers"))])).toThrow(/ninguna petición/);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("probar-nc-parcial-sandbox — payload", () => {
  const base = parseArgs(["--pregunta=a", ...ARGS]) as NcArgs;

  it("a: taxed_price y motivo 1; b: price y motivo 7 — cada pregunta cambia una sola cosa", () => {
    const a = buildCreditNotePayload(base, "2026-11-17");
    const b = buildCreditNotePayload({ ...base, mode: "b" }, "2026-11-17");
    expect(a.items[0]).toMatchObject({ taxed_price: 11_900 });
    expect(a.items[0]).not.toHaveProperty("price");
    expect(a.reason).toBe(1);
    expect(b.items[0]).toMatchObject({ price: 10_000 });
    expect(b.items[0]).not.toHaveProperty("taxed_price");
    expect(b.reason).toBe(7);
  });

  it("stamp.send true y mail.send false; cualquier otra cosa se niega", () => {
    const p = buildCreditNotePayload(base, "2026-11-17");
    expect(p.stamp.send).toBe(true);
    expect(p.mail.send).toBe(false);
    expect(() => assertFlags(p)).not.toThrow();
    expect(() => assertFlags({ stamp: { send: false }, mail: { send: false } })).toThrow(/stamp/);
    expect(() => assertFlags({ stamp: { send: true }, mail: { send: true } })).toThrow(/mail/);
  });

  it("la fecha es de Bogotá, no UTC; la clave es alfanumérica ≤ 30", () => {
    expect(bogotaDate(new Date("2026-11-18T03:30:00Z"))).toBe("2026-11-17");
    expect(newIdempotencyKey()).toMatch(/^[A-Za-z0-9]{1,30}$/);
  });
});

describe("probar-nc-parcial-sandbox — cupo y sin reintentos", () => {
  it("cupo: 2 por pregunta (auth + 1 POST) y 2 en catálogos", () => {
    expect(QUOTA).toEqual({ a: 2, b: 2, catalogos: 2 });
  });

  it("el cliente lanza antes de exceder el cupo", async () => {
    const f = vi.fn<typeof fetch>(async () => json(200, {}));
    const c = createClient({ ...deps(f), max: 1 });
    await c.call("GET", "/x", {});
    await expect(c.call("GET", "/y", {})).rejects.toThrow(/Cupo agotado/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("un 500 en el POST no se reintenta: auth + 1 POST y nada más", async () => {
    const f = vi.fn<typeof fetch>(async (url) => (String(url).endsWith("/auth") ? json(200, { access_token: "t" }) : json(500, { Errors: [{ Code: "x", Message: "boom" }] })));
    const out = await run(["--pregunta=a", ...ARGS], ENV, deps(f));
    expect(f).toHaveBeenCalledTimes(2);
    expect(out).toMatch(/NO CONCLUYENTE/);
    const post = f.mock.calls[1];
    expect(post[0]).toBe(`${BASE}/v1/credit-notes`);
    expect((post[1]?.headers as Record<string, string>)["Idempotency-Key"]).toMatch(/^[A-Za-z0-9]{1,30}$/);
  });

  it("no imprime token ni credenciales", async () => {
    const f = vi.fn<typeof fetch>(async (url) => (String(url).endsWith("/auth") ? json(200, { access_token: "TOKEN-SECRETO" }) : json(400, {})));
    const out = await run(["--pregunta=b", ...ARGS], ENV, deps(f));
    expect(out).not.toMatch(/TOKEN-SECRETO|clave-secreta/);
  });
});

describe("probar-nc-parcial-sandbox — veredicto", () => {
  it("201 ⇒ aceptó", () => expect(verdict("a", 201, {})).toMatch(/^ACEPTÓ/));
  it("error que nombra taxed_price o price ⇒ rechazó nombrando el campo", () => {
    expect(verdict("a", 400, { Errors: [{ Code: "invalid_field", Message: "taxed_price no es válido" }] })).toMatch(/^RECHAZÓ/);
    expect(verdict("a", 400, { Errors: [{ Code: "required", Message: "price es obligatorio" }] })).toMatch(/^RECHAZÓ/);
    expect(verdict("b", 400, { Errors: [{ Code: "invalid_reason", Message: "reason fuera de rango" }] })).toMatch(/^RECHAZÓ/);
  });
  it("invalid_document ⇒ no concluyente (la DIAN tapa los campos)", () => {
    expect(verdict("a", 400, { Errors: [{ Code: "invalid_document", Message: "debe enviarse a la DIAN" }] })).toMatch(/^NO CONCLUYENTE/);
  });
  it("error sin el campo ⇒ no concluyente", () => {
    expect(verdict("b", 400, { Errors: [{ Code: "z", Message: "otra cosa" }] })).toMatch(/^NO CONCLUYENTE/);
  });
});
