import { describe, it, expect } from "vitest";
import { rateLimitWaitMs } from "./siigoRateLimit";

const base = { remainingMs: 100_000, reserveMs: 0, random: () => 0 };

describe("rateLimitWaitMs", () => {
  it("backs off 1 s then 2 s without Retry-After", () => {
    expect(rateLimitWaitMs({ ...base, attempt: 0 })).toBe(1000);
    expect(rateLimitWaitMs({ ...base, attempt: 1 })).toBe(2000);
  });
  it("adds jitter up to 250 ms and never exceeds the 4 s cap", () => {
    expect(rateLimitWaitMs({ ...base, attempt: 0, random: () => 0.999 })).toBe(1250);
    expect(rateLimitWaitMs({ ...base, attempt: 1, random: () => 0.999 })).toBe(2250);
  });
  it("honours Retry-After when <= 10 s", () => {
    expect(rateLimitWaitMs({ ...base, attempt: 0, retryAfter: "3" })).toBe(3000);
    expect(rateLimitWaitMs({ ...base, attempt: 1, retryAfter: "10" })).toBe(10_000);
    expect(rateLimitWaitMs({ ...base, attempt: 0, retryAfter: "0" })).toBe(0);
  });
  it("falls back to backoff when Retry-After is > 10 s or not numeric", () => {
    expect(rateLimitWaitMs({ ...base, attempt: 0, retryAfter: "30" })).toBe(1000);
    expect(rateLimitWaitMs({ ...base, attempt: 0, retryAfter: "abc" })).toBe(1000);
    expect(rateLimitWaitMs({ ...base, attempt: 0, retryAfter: "Wed, 21 Oct 2026 07:28:00 GMT" })).toBe(1000);
    expect(rateLimitWaitMs({ ...base, attempt: 0, retryAfter: "-1" })).toBe(1000);
    expect(rateLimitWaitMs({ ...base, attempt: 0, retryAfter: null })).toBe(1000);
  });
  it("returns null when wait + reserve does not fit the deadline", () => {
    expect(rateLimitWaitMs({ ...base, attempt: 0, remainingMs: 1000, reserveMs: 1 })).toBeNull();
    expect(rateLimitWaitMs({ ...base, attempt: 0, remainingMs: 1001, reserveMs: 1 })).toBe(1000);
    expect(rateLimitWaitMs({ ...base, attempt: 0, remainingMs: 1000, reserveMs: 0 })).toBe(1000);
    expect(rateLimitWaitMs({ ...base, attempt: 0, remainingMs: 0 })).toBeNull();
  });
  it("returns null from attempt 2 on", () => {
    expect(rateLimitWaitMs({ ...base, attempt: 2 })).toBeNull();
    expect(rateLimitWaitMs({ ...base, attempt: 5, retryAfter: "1" })).toBeNull();
  });
});
