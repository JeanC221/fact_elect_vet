import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * D1 — account-enumeration resistance, asserted by counting work rather than by
 * measuring time.
 *
 * The risk this file exists for: scrypt is ~100ms by design, so an
 * `authenticate` that derives ONLY when the email matched answers an unknown
 * address in ~0ms and a known one in ~100ms. That gap is trivially measurable
 * over the network and turns the login form into an oracle for which addresses
 * exist. The pre-D1 code did not have that gap — it always computed one SHA-256
 * — so introducing it while "improving" the hashing would have been a
 * regression smuggled in behind a fix.
 *
 * A timing assertion would be flaky in CI. Counting derivations is exact and
 * tests the same property: one derivation per attempt, always.
 *
 * Lives in its own file because `vi.mock` is hoisted and file-scoped, and the
 * rest of `auth.test.ts` needs the REAL hashing.
 */
const { verifyPasswordSpy } = vi.hoisted(() => ({
  verifyPasswordSpy: vi.fn(async () => false),
}));

vi.mock("@/services/passwordHash", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/passwordHash")>();
  return { ...actual, verifyPassword: verifyPasswordSpy };
});

const { authenticate } = await import("@/services/auth");

const ADMIN_SCRYPT_HASH =
  "scrypt$16384$8$1$lEhYNR0VHi1z7J7SURLDJA$JjtvTraMwjYis0wdSrl_4jI3Ybsm3NxQ15XcPqfIVp0";
const EMPLOYEE_SCRYPT_HASH =
  "scrypt$16384$8$1$fUj7UssoZfPwZ61VqKjq_g$_Nq-BpPyVZvqSBta_p2MGuFKVQ1WhlpoCMHIzLS9Jrk";

describe("authenticate — constant work regardless of whether the email exists (D1)", () => {
  beforeEach(() => {
    verifyPasswordSpy.mockClear();
    process.env.JWT_SECRET = "test-secret-key-0123456789";
    process.env.EMPLOYEE_EMAIL = "recepcion@vet.com";
    process.env.EMPLOYEE_PASSWORD_HASH = EMPLOYEE_SCRYPT_HASH;
    process.env.ADMIN_EMAIL = "admin@vet.com";
    process.env.ADMIN_PASSWORD_HASH = ADMIN_SCRYPT_HASH;
  });
  afterEach(() => {
    delete process.env.JWT_SECRET;
    delete process.env.EMPLOYEE_EMAIL;
    delete process.env.EMPLOYEE_PASSWORD_HASH;
    delete process.env.ADMIN_EMAIL;
    delete process.env.ADMIN_PASSWORD_HASH;
  });

  it("derives exactly once for an email that does NOT exist", async () => {
    await expect(authenticate("desconocido@vet.com", "whatever123")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
  });

  it("derives exactly once for an email that DOES exist", async () => {
    await expect(authenticate("admin@vet.com", "whatever123")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
  });

  it("derives exactly once for the receptionist address too", async () => {
    await expect(authenticate("recepcion@vet.com", "whatever123")).rejects.toMatchObject({
      code: "invalid_credentials",
    });
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
  });

  it("does not check the password against BOTH stored hashes when one matches", async () => {
    // Deriving twice would be the mirror-image leak: a known address would cost
    // double the work of an unknown one.
    await expect(authenticate("admin@vet.com", "whatever123")).rejects.toBeTruthy();
    expect(verifyPasswordSpy).toHaveBeenCalledTimes(1);
    expect(verifyPasswordSpy).toHaveBeenCalledWith("whatever123", ADMIN_SCRYPT_HASH);
  });
});
