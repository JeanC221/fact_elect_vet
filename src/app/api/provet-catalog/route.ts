import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCatalogItems, ProvetApiError } from "@/services/provetApi";
import { requireSession } from "@/services/routeGuard";
import type { CatalogItemRef } from "@/mappers/catalogMapping";

export const dynamic = "force-dynamic";

/**
 * H-16 — Provet's master item catalog, as the mapping screen consumes it.
 * Design: `docs/DISENO_H16_CATALOGO.md`.
 *
 * Session-only, not admin: it is a read with no fiscal consequence, and the
 * mapping screen is already readable by reception (writes to the mapping stay
 * admin-only in `/api/catalog-mapping` PUT).
 *
 * ## `code` is the Provet item ID
 *
 * Not Provet's own `code` field. The saved mapping is keyed on the item id —
 * `provetToQueue.ts` extracts it from `invoicerow.item` — and `/item/` returns
 * ids from that same space (measured 2026-09-18). Returning the `code` field
 * instead would make every saved mapping look unmapped at once. Provet's
 * `code` travels separately as `itemCode`, used only to suggest mappings.
 *
 * ## Failure is a 502, never an empty list
 *
 * This matters more here than on most routes. The client feeds this list to
 * `reconcileMapping`, which DROPS every saved mapping whose key is absent. A
 * `200 { items: [] }` on a Provet outage, a 429 or a revoked `settings-items`
 * permission would therefore wipe the whole mapping the moment someone saved.
 * So the error body deliberately carries no `items` field at all: there is
 * nothing a careless client could adopt as "the catalog".
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  try {
    const token = await getProvetAccessToken();
    const raw = await fetchCatalogItems(token);
    const items: CatalogItemRef[] = raw.map((r) => ({
      code: r.id,
      // Provet's own `code` field, kept apart from the key: only the mapping
      // suggestions compare it with Siigo's product code.
      itemCode: r.code.trim() || null,
      name: r.name,
      archived: r.archived,
      hidden: r.hide_on_consultation,
      // Same response, no extra call: the unmapped-items export groups by it.
      typeCode: r.type_code,
    }));
    return NextResponse.json({ items, count: items.length });
  } catch (err) {
    const code = err instanceof ProvetAuthError || err instanceof ProvetApiError ? err.code : "unknown";
    const message = err instanceof Error ? err.message : "Error desconocido al consultar el catálogo de Provet.";
    return NextResponse.json({ error: { code, message } }, { status: 502 });
  }
}
