import { describe, expect, it, vi } from "vitest";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import {
  QUOTA,
  assertNoSendFlags,
  assertSandboxTarget,
  bogotaDate,
  buildInvoicePayload,
  buildVoucherPayload,
  createClient,
  dueOf,
  errorsOf,
  newIdempotencyKey,
  parseArgs,
  run,
  s2Verdict,
  type EmitArgs,
} from "../../scripts/probar-p4-credito-sandbox";

/**
 * P4/A2 T10 — sonda S2 (plan A2 §9). Solo las guardas: la sonda no puede tocar
 * producción, no gasta más del cupo, no timbra ni envía correo.
 */
const SANDBOX_ENV = {
  SIIGO_SANDBOX_MODE: "true",
  SIIGO_USERNAME: "sandbox@siigoapi.com",
  SIIGO_ACCESS_KEY: "clave-secreta",
  SIIGO_PARTNER_ID: "PartnerPrueba",
};
const BASE = "https://api.siigo.com";
const ARGS = [
  "--document-type=101",
  "--seller=202",
  "--credit-payment-type=303",
  "--product=PRD-1",
  "--tax19=404",
  "--voucher-document-type=505",
  "--cash-payment-type=606",
];

function deps(fetchImpl: typeof fetch) {
  return { fetch: fetchImpl, baseUrl: BASE, pauseMs: 0, sleep: async () => {}, now: () => new Date("2026-11-16T03:30:00Z") };
}

describe("probar-p4-credito-sandbox — guarda de destino", () => {
  it("acepta solo sandbox: SIIGO_SANDBOX_MODE=true + usuario @siigoapi.com + https://api.siigo.com", () => {
    expect(assertSandboxTarget(SANDBOX_ENV, BASE).username).toBe("sandbox@siigoapi.com");
  });

  it.each([
    ["SIIGO_SANDBOX_MODE ausente", { ...SANDBOX_ENV, SIIGO_SANDBOX_MODE: undefined }, BASE],
    ["SIIGO_SANDBOX_MODE=false", { ...SANDBOX_ENV, SIIGO_SANDBOX_MODE: "false" }, BASE],
    ["usuario de producción", { ...SANDBOX_ENV, SIIGO_USERNAME: "contabilidad@clinica.com" }, BASE],
    ["usuario que solo contiene el dominio", { ...SANDBOX_ENV, SIIGO_USERNAME: "x@siigoapi.com.evil.co" }, BASE],
    ["otro host", SANDBOX_ENV, "https://proxy.interno.co"],
    ["host parecido", SANDBOX_ENV, "https://api.siigo.com.evil.co"],
    ["http sin TLS", SANDBOX_ENV, "http://api.siigo.com"],
    ["credencial faltante", { ...SANDBOX_ENV, SIIGO_ACCESS_KEY: "" }, BASE],
  ])("rechaza: %s", (_label, env, base) => {
    expect(() => assertSandboxTarget(env, base)).toThrow(/ninguna petición/);
  });

  it("una guarda fallida no hace NINGUNA petición, en ningún modo", async () => {
    const f = vi.fn<typeof fetch>();
    for (const extra of [[], ["--sin-recibo"], ["--verificar=abc-123"], ["--catalogos"]]) {
      await expect(run([...ARGS, ...extra], { ...SANDBOX_ENV, SIIGO_USERNAME: "real@clinica.com" }, deps(f))).rejects.toThrow(/ninguna petición/);
    }
    expect(f).not.toHaveBeenCalled();
  });

  it("argumentos inválidos fallan antes de cualquier petición", async () => {
    const f = vi.fn<typeof fetch>();
    await expect(run(["--document-type=abc"], SANDBOX_ENV, deps(f))).rejects.toThrow(/ninguna petición/);
    expect(f).not.toHaveBeenCalled();
    expect(() => parseArgs(["--verificar=../../v1/customers"])).toThrow(/ninguna petición/);
  });
});

describe("probar-p4-credito-sandbox — cupo", () => {
  it("el cupo por modo es el autorizable: completa 6, sin-recibo 3, verificar 2, catálogos 4", () => {
    expect(QUOTA).toEqual({ completa: 6, "sin-recibo": 3, verificar: 2, catalogos: 4 });
  });

  it("lanza ANTES de la petición que excede el cupo, sin llamar a fetch", async () => {
    const f = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
    const c = createClient({ ...deps(f), max: 2 });
    await c.call("GET", "/a", {});
    await c.call("GET", "/b", {});
    await expect(c.call("GET", "/c", {})).rejects.toThrow(/Cupo agotado/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("no reintenta un 500: un POST de FV con 500 detiene la sonda (auth + POST, nada más)", async () => {
    const f = vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith("/auth")
        ? new Response(JSON.stringify({ access_token: "tok" }), { status: 200 })
        : new Response(JSON.stringify({ Errors: [{ Code: "server_error" }] }), { status: 500 }),
    );
    const report = await run(ARGS, SANDBOX_ENV, deps(f));
    expect(f).toHaveBeenCalledTimes(2);
    expect(report).toContain("HTTP 500");
    expect(report).toMatch(/NO se reintenta/);
  });

  it("cada POST lleva Partner-Id y una Idempotency-Key alfanumérica ≤ 30, distinta por POST", async () => {
    const keys: string[] = [];
    const f = vi.fn<typeof fetch>(async (url, init) => {
      const h = init?.headers as Record<string, string>;
      expect(h["Partner-Id"]).toBe("PartnerPrueba");
      if (String(url).endsWith("/auth")) expect(h["Idempotency-Key"]).toBeUndefined();
      else if (init?.method === "POST") keys.push(h["Idempotency-Key"]);
      const path = new URL(String(url)).pathname;
      if (path === "/auth") return new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });
      if (path === "/v1/invoices") return new Response(JSON.stringify({ id: "fv-1", name: "FV-1-7", prefix: "FV-1", number: 7, total: 11900, balance: 11900 }), { status: 201 });
      if (path === "/v1/vouchers") return new Response(JSON.stringify({ id: "rc-1" }), { status: 201 });
      return new Response(JSON.stringify({ id: "x", balance: 0, payments: [] }), { status: 200 });
    });
    const report = await run(ARGS, SANDBOX_ENV, deps(f));
    expect(f).toHaveBeenCalledTimes(QUOTA.completa);
    expect(keys).toHaveLength(2); // FV + RC; /auth no lleva clave (igual que src/services/siigoAuth.ts)
    expect(new Set(keys).size).toBe(2);
    expect(report).toContain("VERDE");
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9]{1,30}$/);
    expect(report).not.toContain("tok");
    expect(report).not.toContain("clave-secreta");
  });

  it("un timeout en el POST de la FV avisa que el documento PUEDE existir y no reintenta", async () => {
    const f = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith("/auth")) return new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    await expect(run(ARGS, SANDBOX_ENV, deps(f))).rejects.toThrow(/PUEDE existir.*NO se reintenta/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("errorsOf lee `errors` en minúscula (forma del 401 de /auth)", () => {
    const body = { status: 401, errors: [{ code: "not_authorized", message: "Incorrect username or password", params: [] }] };
    expect(errorsOf(body)).toBe("not_authorized: Incorrect username or password");
    expect(errorsOf({ Errors: [{ Code: "invalid_total_payments", Message: "x" }] })).toBe("invalid_total_payments: x");
  });

  it("newIdempotencyKey cumple la ley de headers de Siigo", () => {
    expect(newIdempotencyKey()).toMatch(/^[A-Za-z0-9]{1,30}$/);
  });
});

describe("probar-p4-credito-sandbox — payloads", () => {
  const args = parseArgs(ARGS) as EmitArgs;

  it("fecha en America/Bogota (03:30Z del 16 es todavía el 15 en Colombia)", () => {
    expect(bogotaDate(new Date("2026-11-16T03:30:00Z"))).toBe("2026-11-15");
  });

  it("la FV pasa el esquema estricto de la app, con stamp.send y mail.send en false y un pago a crédito due_date = date", () => {
    const p = buildInvoicePayload(args, "2026-11-15", "12345678");
    expect(siigoInvoicePayloadSchema.parse(p)).toBeTruthy();
    expect(p.stamp).toEqual({ send: false });
    expect(p.mail).toEqual({ send: false });
    expect(p.payments).toEqual([{ id: 303, value: 11900, due_date: "2026-11-15" }]);
  });

  it("assertNoSendFlags rechaza un payload que timbraría o enviaría correo", () => {
    const p = buildInvoicePayload(args, "2026-11-15", "12345678");
    expect(() => assertNoSendFlags(p)).not.toThrow();
    expect(() => assertNoSendFlags({ ...p, stamp: { send: true } })).toThrow(/stamp/);
    expect(() => assertNoSendFlags({ ...p, mail: { send: true } })).toThrow(/mail/);
  });

  it("el recibo es UN DebtPayment por el total contra la cuota de la FV", () => {
    const v = buildVoucherPayload(args, "2026-11-15", "9112345678", { prefix: "FV-1", consecutive: 7 }, 11900);
    expect(v.type).toBe("DebtPayment");
    expect(v.items).toEqual([{ due: { prefix: "FV-1", consecutive: 7, quote: 1, date: "2026-11-15" }, value: 11900 }]);
    expect(v.payment).toEqual({ id: 606, value: 11900 });
  });

  it("dueOf toma la cuota de `name` y exige acuerdo con prefix/number", () => {
    expect(dueOf({ name: "FV-1-7", prefix: "FV-1", number: 7 })).toEqual({ prefix: "FV-1", consecutive: 7 });
    expect(dueOf({ name: "FV-1-7" })).toEqual({ prefix: "FV-1", consecutive: 7 });
    expect(dueOf({ name: "FV-1-7", prefix: "FV", number: 7 })).toBeNull();
    expect(dueOf({ name: "FV-1-7", number: 8 })).toBeNull();
    expect(dueOf({ prefix: "FV-1", number: 7 })).toBeNull();
  });

  it("s2Verdict: verde solo con balance exactamente 0", () => {
    expect(s2Verdict({ balance: 0 })).toMatch(/VERDE/);
    expect(s2Verdict({ balance: 11900 })).toMatch(/NO verde/);
    expect(s2Verdict({})).toMatch(/NO verde/);
  });

  it("--verificar imprime el veredicto", async () => {
    const f = vi.fn<typeof fetch>(async (url) =>
      String(url).endsWith("/auth")
        ? new Response(JSON.stringify({ access_token: "tok" }), { status: 200 })
        : new Response(JSON.stringify({ id: "fv-1", balance: 0, payments: [] }), { status: 200 }),
    );
    expect(await run(["--verificar=fv-1"], SANDBOX_ENV, deps(f))).toMatch(/VEREDICTO S2: balance 0/);
    expect(f).toHaveBeenCalledTimes(QUOTA.verificar);
  });

  it("sin prefix/number en la respuesta de la FV no se envía el recibo (falla en voz alta)", async () => {
    const f = vi.fn<typeof fetch>(async (url) => {
      const path = new URL(String(url)).pathname;
      if (path === "/auth") return new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });
      if (path === "/v1/invoices") return new Response(JSON.stringify({ id: "fv-1" }), { status: 201 });
      return new Response(JSON.stringify({ id: "fv-1", balance: 11900 }), { status: 200 });
    });
    const report = await run(ARGS, SANDBOX_ENV, deps(f));
    expect(f.mock.calls.map(([u, i]) => `${i?.method} ${new URL(String(u)).pathname}`)).not.toContain("POST /v1/vouchers");
    expect(report).toMatch(/no se envía el recibo/);
  });
});
