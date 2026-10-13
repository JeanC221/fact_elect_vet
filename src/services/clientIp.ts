import { isIP } from "node:net";

/**
 * Task 8.5 (§13.2-D.2) — the client IP the login throttles on, or `null` (no
 * per-IP limit; the per-email one still applies). Only Vercel's `x-real-ip`:
 * `x-forwarded-for` is whatever the client sent. Off Vercel the header is also
 * client-controlled, so the IP limit is only as good as the hosting (§13.2-H).
 *
 * IPv6 is bucketed by its /64: one host usually owns a whole /64 and could
 * otherwise rotate addresses inside it for free. IPv4-mapped IPv6 (any
 * spelling) → its IPv4.
 */
export function clientIpKey(headers: Headers): string | null {
  // Not `ipAddress()` from @vercel/functions: it takes any object with an own
  // `headers` property for a Request and reads `.headers.get`. Next's
  // `await headers()` (HeadersAdapter) has such a property — an internal plain
  // object — so the login threw "get is not a function" in production (T8).
  const raw = headers.get("x-real-ip")?.trim().toLowerCase();
  if (!raw) return null;
  if (isIP(raw) === 4) return raw;
  if (isIP(raw) !== 6) return null;
  // Dotted tail → two hex groups, then expand "::" to exactly 8 groups.
  const hex = raw.replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) =>
    `${((+a << 8) | +b).toString(16)}:${((+c << 8) | +d).toString(16)}`);
  const [head, tail] = hex.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right].map((g) => parseInt(g, 16));
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join(".");
  }
  return `${groups.slice(0, 4).map((g) => g.toString(16)).join(":")}::/64`;
}
