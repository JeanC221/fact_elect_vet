import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import * as route from "./route";

vi.mock("@/services/healthCheck", async () => {
  const actual = await vi.importActual<typeof import("@/services/healthCheck")>("@/services/healthCheck");
  return { ...actual, checkHealth: vi.fn() };
});

import { checkHealth } from "@/services/healthCheck";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

let employeeCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  employeeCookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const report = {
  services: [
    { name: "provet", label: "Provet Cloud", state: "online", latencyMs: 10, detail: "Operativo", checkedAt: "2026-11-04T00:00:00.000Z" },
    { name: "siigo", label: "Siigo Nube", state: "online", latencyMs: 10, detail: "Operativo", checkedAt: "2026-11-04T00:00:00.000Z" },
    { name: "dian", label: "DIAN (vía Siigo)", state: "online", latencyMs: 10, detail: "Operativo", checkedAt: "2026-11-04T00:00:00.000Z" },
  ],
  overall: "online",
  checkedAt: "2026-11-04T00:00:00.000Z",
} as const;

describe("/api/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkHealth).mockResolvedValue(report as never);
  });

  /**
   * Audit 2026-11-04 (F-01). `POST /api/health` took Siigo credentials from the
   * body behind `requireSession` only: an employee could probe credentials
   * against Siigo's `/auth` (and burn its error budget), the gap A-1 closed in
   * `/api/credentials/health`. No screen ever called it (`HealthCheckStatus`
   * uses GET), so the method is gone.
   */
  it("F-01 — has no POST: credentials are validated only by the admin-only /api/credentials/health", () => {
    expect((route as Record<string, unknown>).POST).toBeUndefined();
  });

  it("GET without a session is 401 and never pings Provet or Siigo", async () => {
    const res = await route.GET(new NextRequest("http://localhost/api/health"));
    expect(res.status).toBe(401);
    expect(checkHealth).not.toHaveBeenCalled();
  });

  it("GET with any session answers the report with the server's own credentials", async () => {
    const res = await route.GET(requestWithCookie("http://localhost/api/health", employeeCookie));
    expect(res.status).toBe(200);
    expect((await res.json()).overall).toBe("online");
    expect(checkHealth).toHaveBeenCalledWith();
  });
});
