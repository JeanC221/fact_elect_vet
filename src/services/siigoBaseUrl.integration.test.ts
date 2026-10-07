import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSiigoAccessToken, resetSiigoAuthCache } from "./siigoAuth";
import { submitInvoice } from "./siigoApi";
import { SiigoConfigError } from "./siigoConfig";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body }) as Response;

beforeEach(() => {
  delete process.env.SIIGO_API_BASE_URL;
  process.env.SIIGO_BASE_URL = "https://alias.example.com";
  process.env.SIIGO_USERNAME = "api-user@vet.com";
  process.env.SIIGO_ACCESS_KEY = "siigo-access-key";
  process.env.SIIGO_PARTNER_ID = "VETPARTNER01";
  resetSiigoAuthCache();
});
afterEach(() => {
  for (const k of ["SIIGO_API_BASE_URL", "SIIGO_BASE_URL", "SIIGO_USERNAME", "SIIGO_ACCESS_KEY", "SIIGO_PARTNER_ID"]) {
    delete process.env[k];
  }
  fetchMock.mockReset();
});

describe("single Siigo base URL", () => {
  it("auth and POST hit the same host", async () => {
    fetchMock.mockResolvedValueOnce(ok({ access_token: "tok", expires_in: 86400 }));
    const { accessToken, partnerId } = await getSiigoAccessToken();
    fetchMock.mockResolvedValueOnce(ok({ id: "x", number: "1", stamp: { status: "Draft" } }));
    await submitInvoice(mockSiigoInvoicePayloads[0], accessToken, partnerId).catch(() => undefined);
    const hosts = fetchMock.mock.calls.map((c) => new URL(String(c[0])).origin);
    expect(hosts).toEqual(["https://alias.example.com", "https://alias.example.com"]);
  });

  it("conflict ⇒ no fetch from auth or POST", async () => {
    process.env.SIIGO_API_BASE_URL = "https://canonical.example.com";
    await expect(getSiigoAccessToken()).rejects.toBeInstanceOf(SiigoConfigError);
    await expect(
      submitInvoice(mockSiigoInvoicePayloads[0], "tok", "VETPARTNER01"),
    ).rejects.toBeInstanceOf(SiigoConfigError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
