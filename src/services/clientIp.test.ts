import { describe, it, expect } from "vitest";
import { HeadersAdapter } from "next/dist/server/web/spec-extension/adapters/headers";
import { clientIpKey } from "./clientIp";

const key = (headers: Record<string, string>) => clientIpKey(new Headers(headers));

describe("clientIpKey (task 8.5, §13.2-D.2)", () => {
  it("IPv4 from x-real-ip", () => {
    expect(key({ "x-real-ip": " 203.0.113.9 " })).toBe("203.0.113.9");
  });

  it("works with the object `await headers()` returns in Next (regression: production login 500)", () => {
    const fromNext = HeadersAdapter.seal(new HeadersAdapter({ "x-real-ip": "203.0.113.9" }));
    expect(clientIpKey(fromNext as unknown as Headers)).toBe("203.0.113.9");
  });

  it("never x-forwarded-for: the client writes it", () => {
    expect(key({ "x-forwarded-for": "203.0.113.9" })).toBeNull();
  });

  it("no header or garbage → null (only the per-email limit applies)", () => {
    expect(key({})).toBeNull();
    for (const bad of ["", "unknown", "203.0.113", "1.2.3.4, 5.6.7.8", "::g", "1.2.3.4:80"]) {
      expect(key({ "x-real-ip": bad })).toBeNull();
    }
  });

  it("IPv6 is bucketed by /64, whatever the spelling", () => {
    const expected = "2001:db8:a:b::/64";
    for (const ip of [
      "2001:db8:a:b::1",
      "2001:DB8:A:B:ffff:ffff:ffff:ffff",
      "2001:0db8:000a:000b:0:0:0:1",
      "2001:db8:a:b:1::",
      "2001:db8:a:b:0:0:1.2.3.4",
    ]) {
      expect(key({ "x-real-ip": ip })).toBe(expected);
    }
    expect(key({ "x-real-ip": "2001:db8:a:c::1" })).not.toBe(expected);
  });

  it("short IPv6 forms expand before cutting", () => {
    expect(key({ "x-real-ip": "::1" })).toBe("0:0:0:0::/64");
    expect(key({ "x-real-ip": "2001:db8::" })).toBe("2001:db8:0:0::/64");
    expect(key({ "x-real-ip": "fe80::1:2:3:4" })).toBe("fe80:0:0:0::/64");
    expect(key({ "x-real-ip": "1:2:3::4:5:6" })).toBe("1:2:3:0::/64");
  });

  it("IPv4-mapped IPv6 counts as its IPv4, whatever the spelling", () => {
    for (const ip of ["::ffff:203.0.113.9", "0:0:0:0:0:ffff:203.0.113.9", "::ffff:cb00:7109", "::FFFF:CB00:7109"]) {
      expect(key({ "x-real-ip": ip })).toBe("203.0.113.9");
    }
  });
});
