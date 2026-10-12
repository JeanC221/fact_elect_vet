import { describe, it, expect, vi } from "vitest";
import { ttlFlight } from "./ttlFlight";

function clock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("ttlFlight", () => {
  it("5 sequential calls within the TTL → 1 run; after the TTL → another", async () => {
    const c = clock();
    const tf = ttlFlight<string, number>(30_000, c.now);
    const fn = vi.fn(async () => 7);
    for (let i = 0; i < 5; i++) {
      await expect(tf.run("k", fn)).resolves.toBe(7);
      c.advance(5_000);
    }
    expect(fn).toHaveBeenCalledTimes(1);
    c.advance(6_000); // 31 s after the leader started
    await tf.run("k", fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("the TTL counts from when the run STARTED, not when it resolved", async () => {
    const c = clock();
    const tf = ttlFlight<string, number>(30_000, c.now);
    const fn = vi.fn(async () => {
      c.advance(20_000); // a slow fan-out
      return 1;
    });
    await tf.run("k", fn);
    c.advance(10_000); // 30 s after start, 10 s after resolve
    await tf.run("k", fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("a rejection leaves no entry: the next call retries", async () => {
    const tf = ttlFlight<string, number>(30_000, clock().now);
    const fn = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(1);
    await expect(tf.run("k", fn)).rejects.toThrow("boom");
    await expect(tf.run("k", fn)).resolves.toBe(1);
    await expect(tf.run("k", fn)).resolves.toBe(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("keys never share values", async () => {
    const tf = ttlFlight<number, string>(30_000, clock().now);
    await expect(tf.run(30, async () => "thirty")).resolves.toBe("thirty");
    await expect(tf.run(5, async () => "five")).resolves.toBe("five");
    await expect(tf.run(30, async () => "other")).resolves.toBe("thirty");
  });

  it("concurrent misses still share one run (single-flight)", async () => {
    const tf = ttlFlight<string, number>(30_000, clock().now);
    const fn = vi.fn(async () => 3);
    await Promise.all([1, 2, 3].map(() => tf.run("k", fn)));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("clear() drops cached values", async () => {
    const tf = ttlFlight<string, number>(30_000, clock().now);
    const fn = vi.fn(async () => 1);
    await tf.run("k", fn);
    tf.clear();
    await tf.run("k", fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("a run slower than the TTL is returned but not stored", async () => {
    const c = clock();
    const tf = ttlFlight<string, number>(30_000, c.now);
    const fn = vi.fn(async () => {
      c.advance(35_000);
      return 1;
    });
    await tf.run("k", fn);
    await tf.run("k", fn);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("a run in flight during clear() does not store its value", async () => {
    const tf = ttlFlight<string, number>(30_000, clock().now);
    let release!: (v: number) => void;
    const slow = tf.run("k", () => new Promise<number>((r) => (release = r)));
    tf.clear();
    release(1);
    await slow;
    const fn = vi.fn(async () => 2);
    await expect(tf.run("k", fn)).resolves.toBe(2);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("invalidate(key): drops that value and detaches its flight; the stale run stores nothing", async () => {
    const tf = ttlFlight<string, number>(30_000, clock().now);
    let resolveStale!: (v: number) => void;
    const fn = vi
      .fn<() => Promise<number>>()
      .mockImplementationOnce(() => new Promise((r) => { resolveStale = r; }))
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(3);
    const stale = tf.run("k", fn);
    tf.invalidate("k");
    const fresh = tf.run("k", fn); // a new flight, not the stale one
    resolveStale(1);
    await expect(stale).resolves.toBe(1);
    await expect(fresh).resolves.toBe(2);
    await expect(tf.run("k", fn)).resolves.toBe(2); // the fresh run's value is cached
    tf.invalidate("k");
    await expect(tf.run("k", fn)).resolves.toBe(3);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("invalidate(key) leaves other keys' cached values", async () => {
    const tf = ttlFlight<string, number>(30_000, clock().now);
    const fn = vi.fn(async () => 1);
    await tf.run("a", fn);
    await tf.run("b", fn);
    tf.invalidate("a");
    await tf.run("b", fn);
    expect(fn).toHaveBeenCalledTimes(2);
    await tf.run("a", fn);
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
