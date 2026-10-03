import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createDeadline } from "./httpTimeout";
import { getProvetAccessToken, resetProvetAuthCache, ProvetAuthError } from "./provetAuth";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  process.env.PROVET_TOKEN_URL = "https://auth.provet.test/token";
  process.env.PROVET_CLIENT_ID = "provet-id";
  process.env.PROVET_CLIENT_SECRET = "provet-secret";
  resetProvetAuthCache();
});

afterEach(() => {
  delete process.env.PROVET_TOKEN_URL;
  delete process.env.PROVET_CLIENT_ID;
  delete process.env.PROVET_CLIENT_SECRET;
  fetchMock.mockReset();
});

const fakeRes = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

describe("getProvetAccessToken", () => {
  it("posts client_credentials form and returns the access_token", async () => {
    fetchMock.mockResolvedValue(
      fakeRes({ access_token: "tok-provet-1", expires_in: 36000, token_type: "Bearer", scope: "restapi" }),
    );
    const token = await getProvetAccessToken();
    expect(token).toBe("tok-provet-1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://auth.provet.test/token");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string> | undefined)?.["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(String(init.body)).toBe("grant_type=client_credentials&client_id=provet-id&client_secret=provet-secret");
  });

  it("reuses a cached token without a second network call", async () => {
    fetchMock.mockResolvedValue(fakeRes({ access_token: "cached-provet" }));
    await getProvetAccessToken();
    await getProvetAccessToken();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("maps a 401 response to ProvetAuthError auth_failed", async () => {
    fetchMock.mockResolvedValue(fakeRes({ detail: "Credenciales inválidas" }, 401));
    const err = await getProvetAccessToken().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProvetAuthError);
    expect((err as ProvetAuthError).code).toBe("auth_failed");
  });

  it("maps network failures to service_unavailable", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const err = await getProvetAccessToken().catch((e: unknown) => e);
    expect((err as ProvetAuthError).code).toBe("service_unavailable");
  });

  it("maps a hung token request to request_timeout", async () => {
    // AbortSignal.timeout is not driven by fake timers: shorten it instead.
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeoutSpy = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => realTimeout(20));
    try {
      fetchMock.mockImplementation(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_res, rej) => {
            init?.signal?.addEventListener("abort", () => rej(init.signal!.reason));
          }),
      );
      const pending = getProvetAccessToken().catch((e: unknown) => e);
      expect(((await pending) as ProvetAuthError).code).toBe("request_timeout");
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it("rejects a malformed token response", async () => {
    fetchMock.mockResolvedValue(fakeRes({ token: "no-access-token" }));
    await expect(getProvetAccessToken()).rejects.toBeInstanceOf(ProvetAuthError);
  });

  it("rejects missing credentials", async () => {
    delete process.env.PROVET_CLIENT_SECRET;
    await expect(getProvetAccessToken()).rejects.toMatchObject({ code: "missing_credentials" });
  });

  describe("deadline (task 2.3)", () => {
    const timeoutError = () => Object.assign(new Error("signal timed out"), { name: "TimeoutError" });

    it("(a) caps the token timeout at the remaining budget", async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
      try {
        fetchMock.mockResolvedValue(fakeRes({ access_token: "t" }));
        await getProvetAccessToken(createDeadline(5_000, () => 0));
        expect(timeoutSpy).toHaveBeenCalledWith(5_000);
      } finally {
        timeoutSpy.mockRestore();
      }
    });

    it("(b) makes no request when the deadline is spent", async () => {
      let t = 0;
      const deadline = createDeadline(1_000, () => t);
      t = 1_000;
      const err = await getProvetAccessToken(deadline).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ProvetAuthError);
      expect((err as ProvetAuthError).code).toBe("request_budget_exhausted");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("(d) without a deadline keeps the 15 s ceiling", async () => {
      const timeoutSpy = vi.spyOn(AbortSignal, "timeout");
      try {
        fetchMock.mockResolvedValue(fakeRes({ access_token: "t" }));
        await getProvetAccessToken();
        expect(timeoutSpy).toHaveBeenCalledWith(15_000);
      } finally {
        timeoutSpy.mockRestore();
      }
    });

    it("(e) a body that times out is request_timeout, not auth_failed", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => {
          throw timeoutError();
        },
      } as unknown as Response);
      await expect(getProvetAccessToken()).rejects.toMatchObject({ code: "request_timeout" });
    });

    it("(e) an error body that times out is request_timeout too", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw timeoutError();
        },
      } as unknown as Response);
      await expect(getProvetAccessToken()).rejects.toMatchObject({ code: "request_timeout" });
    });
  });

  describe("single-flight (task 2.6)", () => {
    const okRes = () => ({ ok: true, status: 200, json: async () => ({ access_token: "tok", expires_in: 3600 }) } as unknown as Response);

    it("5 concurrent misses -> 1 fetch", async () => {
      fetchMock.mockImplementation(async () => okRes());
      const out = await Promise.all([1, 2, 3, 4, 5].map(() => getProvetAccessToken()));
      expect(new Set(out)).toEqual(new Set(["tok"]));
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("a rejected flight is not cached: the next call retries", async () => {
      fetchMock.mockRejectedValueOnce(new Error("net")).mockImplementation(async () => okRes());
      await expect(getProvetAccessToken()).rejects.toMatchObject({ code: "service_unavailable" });
      await expect(getProvetAccessToken()).resolves.toBe("tok");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("a joiner with a short deadline gets its own error; the flight serves the others", async () => {
      vi.useFakeTimers();
      let release!: (r: Response) => void;
      fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = r)));
      const leader = getProvetAccessToken();
      const joiner = getProvetAccessToken(createDeadline(1_000, () => Date.now()));
      const joinerErr = joiner.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await joinerErr).toMatchObject({ code: "request_budget_exhausted" });
      release(okRes());
      await expect(leader).resolves.toBe("tok");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
