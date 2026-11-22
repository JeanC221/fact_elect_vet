import { describe, expect, it, vi } from "vitest";
import { customerKey, forgetCustomer, readSiigoCustomer, settledCustomerState, type SiigoCustomerCache } from "./siigoCustomerLookup";

const found = { ok: true, data: { status: "found", name: "Ana", emails: ["a@x.co"] } };

describe("readSiigoCustomer", () => {
  it("guarda lo que Siigo confirmó y no vuelve a preguntar", async () => {
    const cache: SiigoCustomerCache = new Map();
    const request = vi.fn().mockResolvedValue(found);
    await readSiigoCustomer("123", false, cache, request);
    const again = await readSiigoCustomer("123", false, cache, request);
    expect(request).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ status: "found", name: "Ana", emails: ["a@x.co"] });
  });

  it("tras forgetCustomer (retry) repite la consulta de ese documento", async () => {
    const cache: SiigoCustomerCache = new Map();
    const request = vi.fn().mockResolvedValue(found);
    await readSiigoCustomer("123", false, cache, request);
    await readSiigoCustomer("999", false, cache, request);
    forgetCustomer(cache, "123", false);
    await readSiigoCustomer("123", false, cache, request);
    await readSiigoCustomer("999", false, cache, request);
    expect(request).toHaveBeenCalledTimes(3); // 123, 999, 123 de nuevo; 999 sigue en caché
  });

  it("un fallo deja «unavailable» y no se guarda: el siguiente intento pregunta otra vez", async () => {
    const cache: SiigoCustomerCache = new Map();
    const request = vi.fn().mockResolvedValueOnce({ ok: false, data: { error: { code: "siigo_error" } } }).mockResolvedValueOnce(found);
    expect(await readSiigoCustomer("123", false, cache, request)).toEqual({ status: "unavailable" });
    expect(await readSiigoCustomer("123", false, cache, request)).toMatchObject({ status: "found" });
  });

  it("red caída o respuesta ilegible ⇒ «unavailable», nunca otro estado", async () => {
    const cache: SiigoCustomerCache = new Map();
    expect(await readSiigoCustomer("1", false, cache, vi.fn().mockRejectedValue(new Error("offline")))).toEqual({ status: "unavailable" });
    expect(await readSiigoCustomer("1", false, cache, vi.fn().mockResolvedValue({ ok: true, data: { status: "found", name: 5 } }))).toEqual({ status: "unavailable" });
  });

  it("not_found se guarda; invalid_document es «idle» y no se guarda", async () => {
    const cache: SiigoCustomerCache = new Map();
    expect(await readSiigoCustomer("1", true, cache, vi.fn().mockResolvedValue({ ok: true, data: { status: "not_found" } }))).toEqual({ status: "not_found" });
    expect(cache.size).toBe(1);
    expect(await readSiigoCustomer("2", true, cache, vi.fn().mockResolvedValue({ ok: false, data: { error: { code: "invalid_document" } } }))).toEqual({ status: "idle" });
    expect(cache.size).toBe(1);
  });
});

describe("settledCustomerState (CE5)", () => {
  const held = { key: "D:123", value: { status: "found" as const, name: "Ana", emails: ["a@x.co"] } };
  it("la respuesta de ese documento se usa tal cual", () => {
    expect(settledCustomerState(held, "D:123")).toEqual(held.value);
  });
  it("una respuesta de otro documento nunca se usa (tras ✎): consultando", () => {
    expect(settledCustomerState(held, "D:999")).toEqual({ status: "loading" });
  });
  it("sin documento: idle", () => {
    expect(settledCustomerState(held, null)).toEqual({ status: "idle" });
    expect(settledCustomerState({ key: null, value: { status: "idle" } }, null)).toEqual({ status: "idle" });
  });
  it("el tipo de documento cuenta: NIT y CC con el mismo número no se confunden", () => {
    expect(settledCustomerState({ ...held, key: customerKey("123", true) }, customerKey("123", false))).toEqual({ status: "loading" });
  });
});
