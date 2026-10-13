import { beforeEach, describe, expect, it, vi } from "vitest";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("@/services/apiClient", () => ({ apiRequest }));

import { loadDianPanel } from "./dianPanelLoad";
import { ANOMALY_MAX_PAGES } from "@/mappers/dianAnomalies";

const NOW = Date.now();
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const fail = { ok: false, status: 503, data: null };
const HEALTHY_BEAT = { status: "ok", lastRunAt: new Date(NOW - 60_000).toISOString(), outcome: "ok", code: null };
const auditPage = (nextCursor: string | null, ids = ["1"]) =>
  ok({
    events: ids.map((id) => ({
      id, occurredAt: new Date(NOW - 3_600_000).toISOString(), event: "dian.refresh", outcome: "uncertain", actorRole: "system",
      httpStatus: null, code: "cap_unproven", consultationId: null, documentId: `nc-${id}`, relatedId: null, amountCents: null, detail: null,
    })),
    count: ids.length,
    nextCursor,
  });

const view = (entries: unknown[] = [], truncated = false, skipped = 0) => ok({ entries, truncated, skipped });

type Answers = Partial<Record<"history" | "claims" | "cn", unknown>> & { audit?: unknown[] };
function answer({ history = view(), claims = ok({ claims: [], count: 0, heartbeat: HEALTHY_BEAT }), cn = ok({ claims: [], count: 0 }), audit = [auditPage(null, [])] }: Answers) {
  let page = 0;
  apiRequest.mockImplementation(async (url: string) => {
    if (url === "/api/invoice-history?view=dian") return history;
    if (url === "/api/invoice-claims") return claims;
    if (url === "/api/credit-note-claims") return cn;
    if (url.startsWith("/api/audit-events?")) return audit[Math.min(page++, audit.length - 1)];
    throw new Error(`unexpected ${url}`);
  });
}

beforeEach(() => {
  apiRequest.mockReset();
});

describe("loadDianPanel", () => {
  it("every source read and nothing pending → complete, no notices; only our own routes are called", async () => {
    answer({});
    const data = await loadDianPanel();
    expect(data).toMatchObject({ complete: true, notices: [] });
    for (const [url] of apiRequest.mock.calls) expect(url).toMatch(/^\/api\/(invoice-history|invoice-claims|credit-note-claims|audit-events\?)/);
  });

  it("history unreadable (HTTP error, bad body or network) → null, never an empty panel", async () => {
    answer({ history: fail });
    expect(await loadDianPanel()).toBeNull();
    answer({ history: ok([]) });
    expect(await loadDianPanel()).toBeNull();
    answer({ history: ok({ nope: true }) });
    expect(await loadDianPanel()).toBeNull();
    apiRequest.mockRejectedValue(new TypeError("network"));
    expect(await loadDianPanel()).toBeNull();
  });

  it("a failed claim list or audit read → warning and NOT complete (no «nothing pending»)", async () => {
    answer({ claims: fail });
    let data = await loadDianPanel();
    expect(data?.complete).toBe(false);
    expect(data?.notices.map((n) => n.text).join(" ")).toContain("bloqueos de emisión");
    // No heartbeat could be read either: the stale-cron warning is not silenced.
    expect(data?.notices.map((n) => n.text).join(" ")).toContain("No se pudo leer cuándo corrió");

    answer({ audit: [auditPage("9"), fail] });
    data = await loadDianPanel();
    expect(data).toMatchObject({ complete: false });
    expect(data?.view.anomalies).toEqual([]);
    expect(data?.notices.map((n) => n.text)).toContain("No se pudo leer la auditoría: no se muestran las anomalías de NC.");
  });

  it("history truncated or with skipped rows → warning and NOT complete (never «nothing pending»)", async () => {
    answer({ history: view([], true) });
    let data = await loadDianPanel();
    expect(data?.complete).toBe(false);
    expect(data?.notices.map((n) => n.text).join(" ")).toContain("más documentos sin aceptar");

    answer({ history: view([], false, 2) });
    data = await loadDianPanel();
    expect(data?.complete).toBe(false);
    expect(data?.notices.map((n) => n.text).join(" ")).toContain("2 registro(s)");
  });

  it("pages the audit trail with the cursor, up to the page cap, and says when it stopped short", async () => {
    answer({ audit: [auditPage("8", ["9"]), auditPage(null, ["8"])] });
    let data = await loadDianPanel();
    expect(data?.view.anomalies.map((a) => a.documentId)).toEqual(["nc-9", "nc-8"]);
    expect(data?.complete).toBe(true);
    const auditCalls = apiRequest.mock.calls.map(([u]) => u as string).filter((u) => u.startsWith("/api/audit-events"));
    expect(new URLSearchParams(auditCalls[1].split("?")[1]).get("before")).toBe("8");

    apiRequest.mockReset();
    answer({ audit: [auditPage("1")] });
    data = await loadDianPanel();
    expect(apiRequest.mock.calls.filter(([u]) => (u as string).startsWith("/api/audit-events"))).toHaveLength(ANOMALY_MAX_PAGES);
    expect(data?.complete).toBe(false);
    expect(data?.notices.some((n) => n.text.startsWith("Anomalías de NC revisadas solo hasta"))).toBe(true);
  });
});
