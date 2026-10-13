import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  getSiigoAccessToken,
  resetSiigoAuthCache,
  SiigoAuthError,
} from "./siigoAuth";
import { createDeadline } from "./httpTimeout";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  process.env.SIIGO_API_BASE_URL = "https://api-sandbox.siigo.com";
  process.env.SIIGO_USERNAME = "api-user@vet.com";
  process.env.SIIGO_ACCESS_KEY = "siigo-access-key";
  process.env.SIIGO_PARTNER_ID = "VetPartner01";
  resetSiigoAuthCache();
});

afterEach(() => {
  delete process.env.SIIGO_API_BASE_URL;
  delete process.env.SIIGO_USERNAME;
  delete process.env.SIIGO_ACCESS_KEY;
  delete process.env.SIIGO_PARTNER_ID;
  fetchMock.mockReset();
  vi.useRealTimers();
});

const fakeRes = (body: unknown, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response;

const callAt = (i: number): [string, RequestInit] =>
  fetchMock.mock.calls[i] as unknown as [string, RequestInit];

describe("getSiigoAccessToken", () => {
  it("fetches a token and returns accessToken + partnerId", async () => {
    fetchMock.mockResolvedValue(
      fakeRes({ access_token: "tok-7751", expires_in: 86400 }),
    );
    const result = await getSiigoAccessToken();
    expect(result.accessToken).toBe("tok-7751");
    expect(result.partnerId).toBe("VetPartner01");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = callAt(0);
    expect(url).toBe("https://api-sandbox.siigo.com/auth");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      username: "api-user@vet.com",
      access_key: "siigo-access-key",
    });
    expect((init.headers as Record<string, string>)["Partner-Id"]).toBe("VetPartner01");
  });

  it.each(["", "ab", "has-hyphen", "has space", "a".repeat(101)])(
    "rejects Partner-Id %j with invalid_partner_id and makes no request",
    async (partnerId) => {
      await expect(
        getSiigoAccessToken({ username: "u", accessKey: "k", partnerId }),
      ).rejects.toMatchObject({ code: "invalid_partner_id", name: "SiigoAuthError" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("maps a 401 response to SiigoAuthError code auth_failed", async () => {
    fetchMock.mockResolvedValue(
      fakeRes({ code: "unauthorized", message: "Credenciales inválidas" }, 401),
    );
    const err = await getSiigoAccessToken().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoAuthError);
    expect((err as SiigoAuthError).code).toBe("auth_failed");
  });

  it("reuses a cached token without a second network call", async () => {
    fetchMock.mockResolvedValue(fakeRes({ access_token: "cached-tok" }));
    await getSiigoAccessToken();
    await getSiigoAccessToken();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("renews the token after expiry", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValueOnce(fakeRes({ access_token: "old-tok", expires_in: 61 }));
    fetchMock.mockResolvedValueOnce(fakeRes({ access_token: "new-tok" }));

    await getSiigoAccessToken();
    await vi.advanceTimersByTimeAsync(2000);
    const result = await getSiigoAccessToken();

    expect(result.accessToken).toBe("new-tok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("maps network failures to service_unavailable", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const err = await getSiigoAccessToken().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SiigoAuthError);
    expect((err as SiigoAuthError).code).toBe("service_unavailable");
  });

  it("rejects a malformed auth response", async () => {
    fetchMock.mockResolvedValue(fakeRes({ token: "missing-access_token" }));
    await expect(getSiigoAccessToken()).rejects.toBeInstanceOf(SiigoAuthError);
  });

  it("rejects missing credentials", async () => {
    delete process.env.SIIGO_ACCESS_KEY;
    await expect(getSiigoAccessToken()).rejects.toMatchObject({
      code: "missing_credentials",
    });
  });

  it("H-7 — aborts and reports a friendly timeout instead of hanging forever (was the other Siigo call with no AbortController, alongside fetchInvoiceFile)", async () => {
    // AbortSignal.timeout uses native timers (not faked): use a short real deadline.
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => {
        const err = new Error("The operation was aborted due to timeout");
        err.name = "TimeoutError";
        reject(err);
      });
    }));
    await expect(getSiigoAccessToken(undefined, createDeadline(30))).rejects.toMatchObject({
      name: "SiigoAuthError",
      code: "request_timeout",
    });
  });

  describe("deadline (task 2.4)", () => {
    it("caps the auth timeout at the remaining budget (10 s)", async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
      try {
        fetchMock.mockResolvedValue(fakeRes({ access_token: "t" }));
        await getSiigoAccessToken(undefined, createDeadline(10_000, () => 0));
        expect(timeoutSpy).toHaveBeenCalledWith(10_000);
      } finally {
        timeoutSpy.mockRestore();
      }
    });

    it("makes no request when the deadline is spent", async () => {
      let t = 0;
      const deadline = createDeadline(1_000, () => t);
      t = 1_000;
      const err = await getSiigoAccessToken(undefined, deadline).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SiigoAuthError);
      expect((err as SiigoAuthError).code).toBe("request_budget_exhausted");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("without a deadline keeps the 120 s ceiling", async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
      try {
        fetchMock.mockResolvedValue(fakeRes({ access_token: "t" }));
        await getSiigoAccessToken();
        expect(timeoutSpy).toHaveBeenCalledWith(120_000);
      } finally {
        timeoutSpy.mockRestore();
      }
    });

    it("a body that times out is request_timeout, not auth_failed", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw Object.assign(new Error("signal timed out"), { name: "TimeoutError" });
        },
      } as unknown as Response);
      await expect(getSiigoAccessToken()).rejects.toMatchObject({ code: "request_timeout" });
    });
  });
});

describe("getSiigoAccessToken (explicit credentials)", () => {
  it("uses explicit credentials instead of env vars", async () => {
    fetchMock.mockResolvedValue(fakeRes({ access_token: "tok-explicit" }));
    const result = await getSiigoAccessToken({
      username: "ui-user@vet.com", accessKey: "ui-key", partnerId: "UiPartner",
    });
    expect(result.accessToken).toBe("tok-explicit");
    expect(result.partnerId).toBe("UiPartner");
    const [, init] = callAt(0);
    expect(JSON.parse(String(init.body))).toEqual({
      username: "ui-user@vet.com", access_key: "ui-key",
    });
  });

  it("caches tokens per partnerId (no collision between credential sets)", async () => {
    fetchMock.mockResolvedValue(fakeRes({ access_token: "tok-a" }));
    await getSiigoAccessToken({ username: "a", accessKey: "k", partnerId: "PartnerA" });
    fetchMock.mockResolvedValue(fakeRes({ access_token: "tok-b" }));
    await getSiigoAccessToken({ username: "b", accessKey: "k", partnerId: "PartnerB" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Reuse cached token for PartnerA (no third fetch)
    const r = await getSiigoAccessToken({ username: "a", accessKey: "k", partnerId: "PartnerA" });
    expect(r.accessToken).toBe("tok-a");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does NOT reuse a cached token when the access key is rotated under the same Partner-Id (health-check must hit /auth for real)", async () => {
    fetchMock.mockResolvedValue(fakeRes({ access_token: "tok-old-key" }));
    const first = await getSiigoAccessToken({ username: "api-user", accessKey: "OLD-KEY", partnerId: "VetPartner01" });
    expect(first.accessToken).toBe("tok-old-key");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Same partnerId, rotated accessKey: must hit /auth again, not silently
    // reuse the still-valid token cached for the old key.
    fetchMock.mockResolvedValue(fakeRes({ access_token: "tok-new-key" }));
    const second = await getSiigoAccessToken({ username: "api-user", accessKey: "NEW-KEY", partnerId: "VetPartner01" });
    expect(second.accessToken).toBe("tok-new-key");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  describe("single-flight (task 2.6)", () => {
    const okRes = () => fakeRes({ access_token: "tok", expires_in: 86400 });

    it("5 concurrent misses -> 1 fetch", async () => {
      fetchMock.mockImplementation(async () => okRes());
      const out = await Promise.all([1, 2, 3, 4, 5].map(() => getSiigoAccessToken()));
      expect(out.every((r) => r.accessToken === "tok")).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("different credentials do not share a flight", async () => {
      fetchMock.mockImplementation(async () => okRes());
      await Promise.all([
        getSiigoAccessToken(),
        getSiigoAccessToken({ username: "b@vet.com", accessKey: "k2", partnerId: "Pid2" }),
      ]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("a rejected flight is not cached: the next call retries", async () => {
      fetchMock.mockRejectedValueOnce(new Error("net")).mockImplementation(async () => okRes());
      await expect(getSiigoAccessToken()).rejects.toMatchObject({ code: "service_unavailable" });
      await expect(getSiigoAccessToken()).resolves.toMatchObject({ accessToken: "tok" });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("a joiner with a short deadline gets its own error; the flight serves the others", async () => {
      vi.useFakeTimers();
      let release!: (r: Response) => void;
      fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = r)));
      const leader = getSiigoAccessToken();
      const joiner = getSiigoAccessToken(undefined, createDeadline(1_000, () => Date.now()));
      const joinerErr = joiner.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await joinerErr).toMatchObject({ code: "request_budget_exhausted" });
      release(okRes());
      await expect(leader).resolves.toMatchObject({ accessToken: "tok" });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
