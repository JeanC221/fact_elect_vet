import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { signSessionToken, verifySignedToken, type SessionClaims } from "@/services/jwt";

const SECRET = "test-secret-key-0123456789";
const CLAIMS: SessionClaims = {
  sub: "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4",
  role: "employee",
  sv: "session-version-abc",
  mcp: false,
  email: "user@vet.com",
};

/** A validly signed token over an arbitrary body (forged shapes, expired tokens). */
async function signRaw(body: unknown): Promise<string> {
  const headerB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payloadB64 = Buffer.from(JSON.stringify(body)).toString("base64url");
  const data = `${headerB64}.${payloadB64}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = Buffer.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)))).toString("base64url");
  return `${data}.${sig}`;
}

const now = () => Math.floor(Date.now() / 1000);

describe("session token v2 (Web Crypto JWT)", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = SECRET;
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
  });

  it("round-trips every claim and stamps iat/exp", async () => {
    const payload = await verifySignedToken(await signSessionToken(CLAIMS));
    expect(payload).toMatchObject({ ...CLAIMS, admin: false });
    expect(payload!.exp).toBeGreaterThan(payload!.iat);
  });

  it("derives admin from role, never from the token", async () => {
    const payload = await verifySignedToken(await signSessionToken({ ...CLAIMS, role: "admin" }));
    expect(payload?.admin).toBe(true);
    // A signed body claiming admin with an employee role is still an employee.
    const forged = await signRaw({ ...CLAIMS, admin: true, iat: now(), exp: now() + 60 });
    expect((await verifySignedToken(forged))?.admin).toBe(false);
  });

  it("signs only the claims, nothing smuggled in by the caller", async () => {
    const token = await signSessionToken({ ...CLAIMS, admin: true } as SessionClaims);
    const body = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    expect(Object.keys(body).sort()).toEqual(["email", "exp", "iat", "mcp", "role", "sub", "sv"]);
  });

  it("returns a frozen payload", async () => {
    const payload = await verifySignedToken(await signSessionToken(CLAIMS));
    expect(Object.isFrozen(payload)).toBe(true);
  });

  it("rejects a tampered token (signature mismatch)", async () => {
    const token = await signSessionToken(CLAIMS);
    expect(await verifySignedToken(`${token.slice(0, -3)}AAA`)).toBeNull();
  });

  it("rejects a token with fewer than 3 parts", async () => {
    expect(await verifySignedToken("a.b")).toBeNull();
    expect(await verifySignedToken("garbage")).toBeNull();
  });

  it("rejects an expired token", async () => {
    expect(await verifySignedToken(await signRaw({ ...CLAIMS, iat: now() - 100, exp: now() - 10 }))).toBeNull();
  });

  it("rejects a pre-8.6 v1 token ({ email, admin, cv }) even with a valid signature", async () => {
    const v1 = await signRaw({ email: "admin@vet.com", admin: true, cv: "fp", iat: now(), exp: now() + 60 });
    expect(await verifySignedToken(v1)).toBeNull();
  });

  it.each([
    ["sub missing", { sub: undefined }],
    ["sub empty", { sub: "" }],
    ["sub too long", { sub: "x".repeat(65) }],
    ["sub not a string", { sub: 7 }],
    ["unknown role", { role: "owner" }],
    ["sv empty", { sv: "" }],
    ["mcp not boolean", { mcp: "false" }],
    ["email missing", { email: undefined }],
    ["exp not a number", { exp: "9999999999" }],
  ])("rejects a signed body with %s", async (_label, override) => {
    const body = { ...CLAIMS, iat: now(), exp: now() + 60, ...override };
    expect(await verifySignedToken(await signRaw(body))).toBeNull();
  });

  it("rejects a signed body that is not an object", async () => {
    expect(await verifySignedToken(await signRaw("hola"))).toBeNull();
    expect(await verifySignedToken(await signRaw(null))).toBeNull();
  });

  it("does NOT check sv on its own — that is sessionToken.ts / auth.ts", async () => {
    // Guards the layering: the token layer cannot know the credential or the row.
    expect(await verifySignedToken(await signSessionToken({ ...CLAIMS, sv: "anything" }))).not.toBeNull();
  });
});
