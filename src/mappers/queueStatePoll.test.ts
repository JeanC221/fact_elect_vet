import { describe, expect, it } from "vitest";
import {
  QUEUE_STATE_POLL_MAX_IDS,
  keepNewerStates,
  mergeQueueStates,
  parseQueueStateResponse,
  pollIds,
  queueStatePollUrl,
} from "./queueStatePoll";
import type { QueueStateWire } from "./queueStateWire";

const st = (state: QueueStateWire["state"], extra: Partial<QueueStateWire> = {}): QueueStateWire => ({ state, reason: null, message: null, ...extra });

describe("pollIds / queueStatePollUrl", () => {
  it("puts the open row first, drops duplicates and caps at one server page", () => {
    expect(pollIds("b", ["a", "b", "c"])).toEqual(["b", "a", "c"]);
    const many = Array.from({ length: 500 }, (_, i) => `id${i}`);
    const ids = pollIds("open", many);
    expect(ids).toHaveLength(QUEUE_STATE_POLL_MAX_IDS);
    expect(ids[0]).toBe("open");
  });

  it("keeps the open row even when it is not listed and the page is full", () => {
    const ids = pollIds("zzz", Array.from({ length: 300 }, (_, i) => `id${i}`));
    expect(ids).toContain("zzz");
  });

  it("builds a single comma-separated, encoded ids parameter", () => {
    expect(queueStatePollUrl(["1", "2"])).toBe("/api/queue-state?ids=1%2C2");
  });
});

describe("parseQueueStateResponse", () => {
  it("reads the states the server classified", () => {
    const out = parseQueueStateResponse({
      rows: [{ id: "1", queueState: st("EN_PROCESO", { reason: "emitting", attemptName: "Andrea" }) }, { id: "2", queueState: null }],
      meta: { queueState: "ok", serverNow: "2026-10-19T10:00:00Z" },
    });
    expect(out?.status).toBe("ok");
    expect([...(out?.states.keys() ?? [])]).toEqual(["1"]);
    expect(out?.states.get("1")?.attemptName).toBe("Andrea");
  });

  it("F.2 — keeps FUERA_DE_CORTE (an unknown state would be dropped and the row would keep a billable one)", () => {
    const out = parseQueueStateResponse({
      rows: [{ id: "1", queueState: st("FUERA_DE_CORTE", { reason: "before_billing_start" }) }],
      meta: { queueState: "ok", serverNow: "2026-10-21T13:00:00Z" },
    });
    expect(out?.states.get("1")?.state).toBe("FUERA_DE_CORTE");
  });

  it("V3.2 — keeps DESCARTADA (dropping it would leave the row looking billable until the 20 s poll)", () => {
    const out = parseQueueStateResponse({
      rows: [{ id: "11260000001", queueState: st("DESCARTADA", { message: "Descartada por Andrea", since: "2026-11-20T15:30:00.000Z" }) }],
      meta: { queueState: "ok", serverNow: "2026-11-20T15:31:00Z" },
    });
    expect(out?.states.get("11260000001")).toMatchObject({ state: "DESCARTADA", since: "2026-11-20T15:30:00.000Z" });
  });

  it("unavailable carries no states", () => {
    expect(parseQueueStateResponse({ rows: [{ id: "1", queueState: null }], meta: { queueState: "unavailable", serverNow: null } })).toEqual({ status: "unavailable", states: new Map() });
  });

  it("ignores unknown states and malformed rows; rejects another shape", () => {
    const out = parseQueueStateResponse({ rows: [{ id: "1", queueState: { state: "HACKED" } }, { id: 5, queueState: st("FACTURADO") }, null, "x"], meta: { queueState: "ok" } });
    expect(out?.states.size).toBe(0);
    expect(parseQueueStateResponse(null)).toBeNull();
    expect(parseQueueStateResponse({ rows: "x", meta: {} })).toBeNull();
    expect(parseQueueStateResponse({ rows: [] })).toBeNull();
  });
});

describe("mergeQueueStates / keepNewerStates", () => {
  const rows = [{ id: "1", queueState: st("PENDIENTE") }, { id: "2", queueState: st("PENDIENTE") }, { id: "3" }];

  it("replaces only the rows whose state differs", () => {
    const out = mergeQueueStates(rows, new Map([["1", st("EN_PROCESO", { reason: "emitting" })]]));
    expect(out).not.toBe(rows);
    expect(out[0].queueState?.state).toBe("EN_PROCESO");
    expect(out[1]).toBe(rows[1]);
    expect(out[2]).toBe(rows[2]);
  });

  it("returns the same array when nothing changed (no render, no hold advance)", () => {
    expect(mergeQueueStates(rows, new Map([["1", st("PENDIENTE")]]))).toBe(rows);
    expect(mergeQueueStates(rows, new Map())).toBe(rows);
    expect(mergeQueueStates(rows, new Map([["999", st("FACTURADO")]]))).toBe(rows);
  });

  it("classifies a row the Provet poll could not", () => {
    expect(mergeQueueStates(rows, new Map([["3", st("FACTURADO")]]))[2].queueState?.state).toBe("FACTURADO");
  });

  it("an older Provet answer does not undo a newer light state", () => {
    const stale = [{ id: "1", queueState: st("PENDIENTE") }];
    const out = keepNewerStates(stale, new Map([["1", st("FACTURADO", { invoiceId: "FV-1" })]]));
    expect(out[0].queueState?.state).toBe("FACTURADO");
    expect(keepNewerStates(stale, new Map())).toBe(stale);
  });
});
