import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { siigoApiBaseUrl, SiigoConfigError } from "./siigoConfig";

beforeEach(() => {
  delete process.env.SIIGO_API_BASE_URL;
  delete process.env.SIIGO_BASE_URL;
});
afterEach(() => {
  delete process.env.SIIGO_API_BASE_URL;
  delete process.env.SIIGO_BASE_URL;
});

describe("siigoApiBaseUrl", () => {
  it("defaults to production when neither variable is set", () => {
    expect(siigoApiBaseUrl()).toBe("https://api.siigo.com");
  });
  it("uses the canonical variable alone", () => {
    process.env.SIIGO_API_BASE_URL = "https://api-sandbox.siigo.com/";
    expect(siigoApiBaseUrl()).toBe("https://api-sandbox.siigo.com");
  });
  it("uses the alias alone", () => {
    process.env.SIIGO_BASE_URL = "https://alias.example.com";
    expect(siigoApiBaseUrl()).toBe("https://alias.example.com");
  });
  it("accepts both when equal (ignoring trailing slash)", () => {
    process.env.SIIGO_API_BASE_URL = "https://a.example.com/";
    process.env.SIIGO_BASE_URL = "https://a.example.com";
    expect(siigoApiBaseUrl()).toBe("https://a.example.com");
  });
  it("throws siigo_base_url_conflict when both differ", () => {
    process.env.SIIGO_API_BASE_URL = "https://a.example.com";
    process.env.SIIGO_BASE_URL = "https://b.example.com";
    expect(() => siigoApiBaseUrl()).toThrow(SiigoConfigError);
    try { siigoApiBaseUrl(); } catch (e) { expect((e as SiigoConfigError).code).toBe("siigo_base_url_conflict"); }
  });
  it("is evaluated on every call", () => {
    process.env.SIIGO_API_BASE_URL = "https://one.example.com";
    expect(siigoApiBaseUrl()).toBe("https://one.example.com");
    process.env.SIIGO_API_BASE_URL = "https://two.example.com";
    expect(siigoApiBaseUrl()).toBe("https://two.example.com");
  });
});
