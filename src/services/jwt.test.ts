import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { signSessionToken, verifySignedToken } from "@/services/jwt";

describe("session token (Web Crypto JWT)", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
  });

  it("round-trips a valid token", async () => {
    const token = await signSessionToken({ email: "user@vet.com" });
    const payload = await verifySignedToken(token);
    expect(payload?.email).toBe("user@vet.com");
    expect(payload?.exp).toBeGreaterThan(payload!.iat);
  });

  it("defaults admin to false when omitted", async () => {
    const token = await signSessionToken({ email: "user@vet.com" });
    expect((await verifySignedToken(token))?.admin).toBe(false);
  });

  it("round-trips the admin flag when set", async () => {
    const token = await signSessionToken({ email: "user@vet.com", admin: true });
    expect((await verifySignedToken(token))?.admin).toBe(true);
  });

  it("rejects a tampered token (signature mismatch)", async () => {
    const token = await signSessionToken({ email: "user@vet.com" });
    const tampered = `${token.slice(0, -3)}AAA`;
    expect(await verifySignedToken(tampered)).toBeNull();
  });

  it("rejects a token with fewer than 3 parts", async () => {
    expect(await verifySignedToken("a.b")).toBeNull();
    expect(await verifySignedToken("garbage")).toBeNull();
  });

  it("rejects an expired token", async () => {
    const now = Math.floor(Date.now() / 1000);
    // Forge a validly-signed token whose exp is already in the past.
    const body = { email: "user@vet.com", admin: false, iat: now - 100, exp: now - 10 };
    const headerB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payloadB64 = Buffer.from(JSON.stringify(body)).toString("base64url");
    const data = `${headerB64}.${payloadB64}`;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(process.env.JWT_SECRET!),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const sig = Buffer.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)))).toString("base64url");
    expect(await verifySignedToken(`${data}.${sig}`)).toBeNull();
  });
});

/**
 * A-3 — the `cv` (credential version) claim at the token layer.
 *
 * This module carries the claim and nothing else: it neither computes a
 * fingerprint nor enforces one, because enforcing it means knowing which role's
 * credential to expect, and the only thing that says so is `admin` inside the
 * payload. `auth.ts` owns that rule, and its enforcement is tested there
 * (`verifySessionToken — credential revocation`). See
 * `docs/DISENO_A3_REVOCACION.md` §3.2.
 */
describe("session token — cv claim (A-3)", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-key-0123456789";
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
  });

  it("round-trips the cv claim when signed with one", async () => {
    const token = await signSessionToken({ email: "user@vet.com", cv: "fingerprint-abc" });
    expect((await verifySignedToken(token))?.cv).toBe("fingerprint-abc");
  });

  it("omits cv entirely when none is supplied, rather than emitting undefined", async () => {
    const token = await signSessionToken({ email: "user@vet.com" });
    const payload = await verifySignedToken(token);
    expect(payload).not.toBeNull();
    expect("cv" in payload!).toBe(false);
  });

  it("does NOT enforce cv on its own — that is auth.ts's job", async () => {
    // Guards the layering: if this ever starts rejecting, the rule has leaked
    // down into the token layer, which cannot know which role to check against.
    const token = await signSessionToken({ email: "user@vet.com", cv: "any-value-at-all" });
    expect(await verifySignedToken(token)).not.toBeNull();
  });
});
