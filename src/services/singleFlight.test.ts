import { describe, it, expect, vi, afterEach } from "vitest";
import { singleFlight } from "./singleFlight";
import { createDeadline } from "./httpTimeout";

afterEach(() => vi.useRealTimers());

const exhausted = () => new Error("exhausted");

describe("singleFlight", () => {
  it("shares one run among concurrent callers", async () => {
    const sf = singleFlight<string, number>();
    const fn = vi.fn(async () => 7);
    const out = await Promise.all([1, 2, 3, 4, 5].map(() => sf.run("k", fn)));
    expect(out).toEqual([7, 7, 7, 7, 7]);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("does not cache a rejection: the next call retries", async () => {
    const sf = singleFlight<string, number>();
    const fn = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(1);
    await expect(sf.run("k", fn)).rejects.toThrow("boom");
    await expect(sf.run("k", fn)).resolves.toBe(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("keys are independent", async () => {
    const sf = singleFlight<string, string>();
    const fn = vi.fn(async () => "x");
    await Promise.all([sf.run("a", fn), sf.run("b", fn)]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("a joiner with a short deadline fails alone; the flight continues", async () => {
    vi.useFakeTimers();
    const sf = singleFlight<string, number>();
    let release!: (v: number) => void;
    const fn = vi.fn(() => new Promise<number>((r) => (release = r)));
    const leader = sf.run("k", fn);
    const joiner = sf.run("k", fn, {
      deadline: createDeadline(1_000, () => Date.now()),
      onExhausted: exhausted,
    });
    const joinerResult = joiner.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await joinerResult).toEqual(exhausted());
    release(9);
    await expect(leader).resolves.toBe(9);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("a joiner with a spent deadline rejects without waiting", async () => {
    const sf = singleFlight<string, number>();
    const fn = vi.fn(() => new Promise<number>(() => {}));
    void sf.run("k", fn);
    await expect(
      sf.run("k", fn, { deadline: createDeadline(0), onExhausted: exhausted }),
    ).rejects.toThrow("exhausted");
  });

  it("forget(key): the next run starts a new flight; earlier callers keep theirs", async () => {
    const sf = singleFlight<string, number>();
    let resolveOld!: (v: number) => void;
    const old = sf.run("k", () => new Promise<number>((r) => { resolveOld = r; }));
    sf.forget("k");
    const fresh = sf.run("k", async () => 2);
    await expect(fresh).resolves.toBe(2);
    resolveOld(1);
    await expect(old).resolves.toBe(1);
    // the old flight settling does not evict a newer one
    let resolveNewer!: (v: number) => void;
    const newer = sf.run("k", () => new Promise<number>((r) => { resolveNewer = r; }));
    const joiner = sf.run("k", async () => 99);
    resolveNewer(3);
    await expect(newer).resolves.toBe(3);
    await expect(joiner).resolves.toBe(3);
  });
});
