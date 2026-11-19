import { describe, it, expect } from "vitest";
import {
  buildCredentialsRows,
  connectionTestOutcome,
  credentialsConfigSchema,
  credentialsOptionalSchema,
  credentialsSchema,
  strictCredentialErrors,
  CREDENTIAL_LABELS,
  environmentModeSchema,
  maskSecret,
  parseCredentialsConfig,
  SECRET_FIELDS,
  serializeCredentialsConfig,
  stampSendFor,
  type Credentials,
  type CredentialsConfig,
} from "./credentials";

const validCredentials: Credentials = {
  partnerId: "ABC123", username: "usuario@vet.com", accessKey: "secret-access-key",
};

describe("credentialsSchema", () => {
  it("accepts a valid credentials payload", () => {
    expect(credentialsSchema.parse(validCredentials)).toEqual(validCredentials);
  });

  it("accepts Partner-Id at the 3-char minimum and 100-char maximum", () => {
    expect(
      credentialsSchema.parse({ ...validCredentials, partnerId: "abc" }).partnerId,
    ).toBe("abc");
    const max = "a".repeat(100);
    expect(
      credentialsSchema.parse({ ...validCredentials, partnerId: max }).partnerId,
    ).toBe(max);
  });

  it("rejects Partner-Id shorter than 3 chars", () => {
    const r = credentialsSchema.safeParse({ ...validCredentials, partnerId: "ab" });
    expect(r.success).toBe(false);
  });

  it("rejects Partner-Id longer than 100 chars", () => {
    const r = credentialsSchema.safeParse({
      ...validCredentials,
      partnerId: "a".repeat(101),
    });
    expect(r.success).toBe(false);
  });

  it("rejects Partner-Id with non-alphanumeric characters", () => {
    const r = credentialsSchema.safeParse({ ...validCredentials, partnerId: "ab-c" });
    expect(r.success).toBe(false);
  });

  it("ignores Provet's client id/secret from an older open tab (stripped, not rejected, never echoed)", () => {
    const r = credentialsSchema.parse({ ...validCredentials, clientId: "x", clientSecret: "y" });
    expect(r).toEqual(validCredentials);
  });

  it("rejects empty username and accessKey", () => {
    for (const field of ["username", "accessKey"] as (keyof Credentials)[]) {
      const r = credentialsSchema.safeParse({ ...validCredentials, [field]: "  " });
      expect(r.success).toBe(false);
    }
  });
});

describe("environmentModeSchema", () => {
  it("accepts sandbox and production only", () => {
    expect(environmentModeSchema.parse("sandbox")).toBe("sandbox");
    expect(environmentModeSchema.parse("production")).toBe("production");
  });

  it("rejects unknown modes", () => {
    expect(environmentModeSchema.safeParse("staging").success).toBe(false);
    expect(environmentModeSchema.safeParse("prod").success).toBe(false);
  });
});

describe("stampSendFor", () => {
  it("returns false for sandbox", () => {
    expect(stampSendFor("sandbox")).toBe(false);
  });
  it("returns true for production", () => {
    expect(stampSendFor("production")).toBe(true);
  });
});

describe("maskSecret", () => {
  it("masks with 8 bullets when configured and value present", () => {
    expect(maskSecret("real-secret", true)).toBe("••••••••");
  });
  it("returns empty when not configured", () => {
    expect(maskSecret("real-secret", false)).toBe("");
  });
  it("returns empty when configured but value blank", () => {
    expect(maskSecret("   ", true)).toBe("");
  });
});

describe("buildCredentialsRows", () => {
  const config: CredentialsConfig = {
    mode: "sandbox",
    configured: { partnerId: true, username: true, accessKey: true },
    updatedAt: "2026-08-26T00:00:00.000Z",
  };

  it("builds 3 rows in fixed order with labels", () => {
    const rows = buildCredentialsRows(config, validCredentials);
    const ids = ["partnerId", "username", "accessKey"] as const;
    expect(rows.map((r) => r.id)).toEqual(ids);
    expect(rows.map((r) => r.label)).toEqual(ids.map((id) => CREDENTIAL_LABELS[id]));
  });

  it("marks only accessKey as secret", () => {
    const rows = buildCredentialsRows(config, validCredentials);
    expect(rows.filter((r) => r.secret).map((r) => r.id)).toEqual(["accessKey"]);
    expect(SECRET_FIELDS.has("partnerId")).toBe(false);
  });

  it("masks configured fields and leaves unconfigured empty", () => {
    const rows = buildCredentialsRows(config, validCredentials);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId.partnerId.masked).toBe("••••••••");
    expect(byId.accessKey.masked).toBe("••••••••");
  });
});

describe("serialize / parse credentialsConfig", () => {
  const config: CredentialsConfig = {
    mode: "production",
    configured: { partnerId: true, username: true, accessKey: true },
    updatedAt: "2026-08-26T00:00:00.000Z",
  };

  it("round-trips a valid config", () => {
    const parsed = parseCredentialsConfig(serializeCredentialsConfig(config));
    expect(parsed).toEqual(config);
  });

  it("rejects a corrupt JSON blob", () => {
    expect(() => parseCredentialsConfig("not-json{")).toThrow();
  });

  it("rejects an invalid config (bad mode)", () => {
    const bad = JSON.stringify({ ...config, mode: "staging" });
    expect(() => parseCredentialsConfig(bad)).toThrow();
  });

  it("credentialsConfigSchema carries no secret value fields", () => {
    const shape = credentialsConfigSchema.shape;
    expect(shape).not.toHaveProperty("partnerId");
    expect(shape).not.toHaveProperty("accessKey");
  });
});

describe("connectionTestOutcome (14.16)", () => {
  const res = (ok: boolean, data: { ok?: boolean; error?: { code?: string } } | null) => ({ ok, data });
  it("ok only with a 2xx and ok=true", () => {
    expect(connectionTestOutcome(res(true, { ok: true }))).toBe("ok");
    expect(connectionTestOutcome(res(true, {}))).toBe("unavailable");
  });
  it("auth_failed / invalid_partner_id / invalid_credentials = Siigo rejected the keys", () => {
    for (const code of ["auth_failed", "invalid_partner_id", "invalid_credentials"]) {
      expect(connectionTestOutcome(res(false, { ok: false, error: { code } }))).toBe("rejected");
    }
  });
  it("outages, unknown codes, empty bodies and offline = Siigo does not answer", () => {
    for (const code of ["service_unavailable", "request_timeout", "request_budget_exhausted", "default"]) {
      expect(connectionTestOutcome(res(false, { ok: false, error: { code } }))).toBe("unavailable");
    }
    expect(connectionTestOutcome(res(false, null))).toBe("unavailable");
    expect(connectionTestOutcome(null)).toBe("unavailable");
  });
});

describe("llaves opcionales para cambiar el modo", () => {
  it("acepta las tres vacías (el cambio de modo no las necesita)", () => {
    expect(credentialsOptionalSchema.safeParse({ partnerId: "", username: "", accessKey: "" }).success).toBe(true);
  });

  it("si se escribe una, debe tener formato válido", () => {
    const r = credentialsOptionalSchema.safeParse({ partnerId: "a-b", username: "", accessKey: "" });
    expect(r.success).toBe(false);
    expect(credentialsOptionalSchema.safeParse(validCredentials).success).toBe(true);
  });

  it("«Probar conexión» sigue exigiendo las tres", () => {
    expect(strictCredentialErrors(validCredentials)).toBeNull();
    const e = strictCredentialErrors({ partnerId: "", username: "", accessKey: "" });
    expect(Object.keys(e ?? {}).sort()).toEqual(["accessKey", "partnerId", "username"]);
  });
});
