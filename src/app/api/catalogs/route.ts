import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { catalogEtag, etagMatches } from "@/mappers/siigoCatalogSnapshot";
import { requireSession } from "@/services/routeGuard";
import { readCatalog, readCatalogVersion } from "@/services/siigoCatalogStore";

export const dynamic = "force-dynamic";

/**
 * `no-cache` (not `no-store`) lets the browser keep the body and revalidate with
 * `If-None-Match` on every call: an unchanged catalog costs a 304, not ~600 KB.
 * `private`: the catalog is per-session data, never for a shared cache.
 */
const CACHE_CONTROL = "private, no-cache";

/**
 * C-12 — the Siigo catalog the last admin synced (`siigo_catalog`). Any session
 * reads it: reception needs it to build the invoice lines. A failure is a 503
 * and the client falls back to its local copy WITH a notice; there is no empty
 * 200 body to be mistaken for "the catalog is empty".
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  try {
    const version = await readCatalogVersion();
    if (etagMatches(req.headers.get("if-none-match"), version)) {
      return new NextResponse(null, { status: 304, headers: { ETag: catalogEtag(version), "Cache-Control": CACHE_CONTROL } });
    }
    const catalog = await readCatalog();
    // The ETag names the version actually read, even if another sync landed since the cheap check.
    return NextResponse.json(catalog, { headers: { ETag: catalogEtag(catalog.version), "Cache-Control": CACHE_CONTROL } });
  } catch (err) {
    console.error("[catalogs] no se pudo leer el catálogo", err);
    return NextResponse.json(
      { error: { code: "storage_unavailable", message: "No se pudo leer el catálogo de Siigo del servidor." } },
      { status: 503 },
    );
  }
}
