import { describe, it, expect } from "vitest";
import { anomalyCoverageNotice, dianAnomalies, dianEventsQuery } from "./dianAnomalies";
import type { AuditEventWire } from "./auditAdmin";

const NOW = new Date("2026-10-06T12:00:00Z");
const hAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const event = (extra: Partial<AuditEventWire>): AuditEventWire => ({
  id: "1",
  occurredAt: hAgo(1).toISOString(),
  event: "dian.refresh",
  outcome: "uncertain",
  actorRole: "system",
  httpStatus: null,
  code: "cap_exceeded",
  consultationId: null,
  documentId: "ncp-9",
  relatedId: null,
  amountCents: null,
  detail: null,
  ...extra,
});

describe("dianAnomalies", () => {
  it("only the three 11.9 codes, grouped per document and code, newest first with the repeat count", () => {
    const list = dianAnomalies(
      [
        event({ id: "5", occurredAt: hAgo(1).toISOString() }),
        event({ id: "4", occurredAt: hAgo(25).toISOString() }),
        event({ id: "3", code: "claim_unchanged", documentId: "nc-2" }),
        event({ id: "2", code: "cap_unproven", documentId: "nc-3" }),
        event({ id: "1", code: "accepted", documentId: "nc-4" }),
        event({ id: "0", event: "claim.reconcile", code: "cap_exceeded", documentId: "nc-5" }),
        event({ id: "9", documentId: null }),
      ],
      NOW,
    );
    expect(list.map((a) => [a.documentId, a.code, a.times, a.seen])).toEqual([
      ["ncp-9", "cap_exceeded", 2, "hace 1 h"],
      ["nc-2", "claim_unchanged", 1, "hace 1 h"],
      ["nc-3", "cap_unproven", 1, "hace 1 h"],
    ]);
    expect(list[0].text).toContain("el área que corresponde");
  });
});

describe("dianEventsQuery", () => {
  it("dian.refresh over the last 30 days, 200 per page, with the cursor when paging", () => {
    const first = new URLSearchParams(dianEventsQuery(NOW, null).slice(1));
    expect(Object.fromEntries(first)).toEqual({ event: "dian.refresh", since: "2026-09-06T12:00:00.000Z", limit: "200" });
    expect(new URLSearchParams(dianEventsQuery(NOW, "42").slice(1)).get("before")).toBe("42");
  });
});

describe("anomalyCoverageNotice", () => {
  it("silent when the window was read whole; otherwise says how far back it reached", () => {
    const events = [event({ id: "2" }), event({ id: "1", occurredAt: hAgo(30).toISOString() })];
    expect(anomalyCoverageNotice(events, false, NOW)).toBeNull();
    expect(anomalyCoverageNotice(events, true, NOW)).toBe(
      "Anomalías de NC revisadas solo hasta hace 30 h (2 consultas DIAN leídas); las anteriores no se muestran.",
    );
  });
});
