import { describe, it, expect } from "vitest";
import { customerIdOnlyEnabled, CUSTOMER_ID_ONLY_DISABLED_CODE, CUSTOMER_ID_ONLY_DISABLED_MESSAGE } from "@/services/idOnlyFlag";

describe("customerIdOnlyEnabled — Plan CE · P-CE1 (off by default)", () => {
  it("only the exact text `true` turns it on (spaces trimmed)", () => {
    expect(customerIdOnlyEnabled({ CUSTOMER_ID_ONLY_ENABLED: "true" })).toBe(true);
    expect(customerIdOnlyEnabled({ CUSTOMER_ID_ONLY_ENABLED: " true " })).toBe(true);
  });

  it.each([undefined, "", "false", "1", "TRUE", "yes", "on"])("%j ⇒ off", (value) => {
    expect(customerIdOnlyEnabled({ CUSTOMER_ID_ONLY_ENABLED: value })).toBe(false);
  });

  it("the refusal says nothing was sent nor held, in Spanish", () => {
    expect(CUSTOMER_ID_ONLY_DISABLED_CODE).toBe("customer_id_only_disabled");
    expect(CUSTOMER_ID_ONLY_DISABLED_MESSAGE).toMatch(/No se envió nada a Siigo/);
    expect(CUSTOMER_ID_ONLY_DISABLED_MESSAGE).toMatch(/nada quedó bloqueado/);
  });
});
