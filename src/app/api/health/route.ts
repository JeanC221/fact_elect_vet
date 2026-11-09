import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { checkHealth } from "@/services/healthCheck";
import { healthReportSchema } from "@/schemas/health";
import { requireSession } from "@/services/routeGuard";

export const dynamic = "force-dynamic";

/**
 * GET /api/health — pings Provet + Siigo with the server's own credentials and
 * returns the HealthReport the header semaphore shows (`HealthCheckStatus`).
 * The UI consumes this same-origin endpoint — never the raw external APIs.
 *
 * Audit 2026-11-04 (F-01): the former `POST` (credentials from the body) is
 * gone. It was reachable by any session, so an employee could probe Siigo
 * credentials — the gap A-1 closed in `/api/credentials/health`, which stays
 * the only (admin-only) way to test credentials typed in Ajustes.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  const report = await checkHealth();
  return NextResponse.json(healthReportSchema.parse(report));
}
