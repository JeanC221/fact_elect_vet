import { describe, it, expect } from "vitest";
import { MIN_CRON_SECRET_LENGTH, bearerToken, verifyCronSecret } from "./cronAuth";

/** Task 6.8 — machine authentication of `/api/claims/reconcile` (§8.2-E). */

const SECRET = "s".repeat(MIN_CRON_SECRET_LENGTH);
const env = (CRON_SECRET?: string) => ({ CRON_SECRET });
const headers = (authorization?: string) => new Headers(authorization === undefined ? {} : { authorization });

describe("bearerToken", () => {
  it("reads the token of a Bearer header, scheme case-insensitive", () => {
    expect(bearerToken(headers(`Bearer ${SECRET}`))).toBe(SECRET);
    expect(bearerToken(headers(`bearer ${SECRET}`))).toBe(SECRET);
    expect(bearerToken(headers(`BEARER   ${SECRET}  `))).toBe(SECRET);
  });

  it("null without the header, with another scheme, an empty token or a token with spaces", () => {
    expect(bearerToken(headers())).toBeNull();
    expect(bearerToken(headers(`Basic ${SECRET}`))).toBeNull();
    expect(bearerToken(headers("Bearer"))).toBeNull();
    expect(bearerToken(headers("Bearer "))).toBeNull();
    expect(bearerToken(headers("Bearer a b"))).toBeNull();
    expect(bearerToken(headers(`Bearer${SECRET}`))).toBeNull();
  });
});

describe("verifyCronSecret", () => {
  it("accepts the exact secret", () => {
    expect(verifyCronSecret(SECRET, env(SECRET))).toEqual({ ok: true });
  });

  it("401 on a wrong, shorter, longer or missing token", () => {
    for (const token of [`${SECRET.slice(1)}x`, SECRET.slice(1), `${SECRET}x`, "", null]) {
      expect(verifyCronSecret(token, env(SECRET)), String(token)).toMatchObject({ ok: false, status: 401, code: "unauthorized" });
    }
  });

  it("503 fail-closed when CRON_SECRET is unset, empty or shorter than 32 characters — even for a matching token", () => {
    const short = SECRET.slice(1);
    for (const secret of [undefined, "", short]) {
      expect(verifyCronSecret(secret ?? "x", env(secret)), String(secret)).toMatchObject({ ok: false, status: 503, code: "cron_not_configured" });
    }
    expect(verifyCronSecret(short, env(short))).toMatchObject({ ok: false, status: 503 });
  });

  it("a secret stored with surrounding whitespace (pasted with a newline) still matches; padding never lifts a short one past 32", () => {
    expect(verifyCronSecret(SECRET, env(`${SECRET}\n`))).toEqual({ ok: true });
    expect(verifyCronSecret(SECRET, env(`  ${SECRET} `))).toEqual({ ok: true });
    const short = SECRET.slice(1);
    expect(verifyCronSecret(short, env(`${short}\n`))).toMatchObject({ ok: false, status: 503 });
  });

  it("the refusal never echoes the secret or the token", () => {
    const res = verifyCronSecret("wrong-token", env(SECRET));
    expect(JSON.stringify(res)).not.toContain(SECRET);
    expect(JSON.stringify(res)).not.toContain("wrong-token");
  });
});
