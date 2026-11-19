import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/services/siigoAuth", () => ({
  getSiigoAccessToken: vi.fn(async () => ({ accessToken: "tok", partnerId: "Partner" })),
}));

import {
  createSiigoInvoiceIndex,
  externalMatchesFor,
  readSiigoInvoiceWindow,
  siigoIndexWindow,
  SIIGO_INDEX_MAX_PAGES,
  SIIGO_INDEX_MAX_STALE_MS,
  SIIGO_INDEX_RETRY_MS,
  SIIGO_INDEX_TTL_MS,
  type IndexedQueueRow,
  type SiigoIndexRead,
  type SiigoIndexReader,
  type SiigoIndexSnapshot,
} from "./siigoInvoiceIndex";
import { toIndexedInvoice } from "@/mappers/siigoExternalMatch";
import { createDeadline } from "./httpTimeout";
import { INSTANCE_ID } from "./provetMetrics";
import { SiigoApiError } from "./siigoApi";
import { getSiigoAccessToken } from "./siigoAuth";
import { buildEmissionMarker } from "@/mappers/emissionMarker";
import type { SiigoIndexedInvoice } from "@/mappers/siigoExternalMatch";

// #16471 / FV-3-19861 (EVIDENCIA §1.19 SG1): finalized 2026-10-20 15:43:38 COT.
const NOW = Date.parse("2026-10-21T15:00:00.000Z"); // 10:00 COT
const DOC = "1012345678";
const fv = (over: Partial<SiigoIndexedInvoice> = {}): SiigoIndexedInvoice => ({
  name: "FV-3-19861",
  customerIdentification: DOC,
  total: 90000,
  date: "2026-10-20",
  observations: "",
  ...over,
});
const row = (over: Partial<IndexedQueueRow> = {}): IndexedQueueRow => ({
  id: "16471",
  identificationType: "CC",
  identificationNumber: DOC,
  total: 90000,
  finalizedAt: "2026-10-20T20:43:38.000Z",
  ...over,
});
const snapshot = (over: Partial<SiigoIndexSnapshot> = {}): SiigoIndexSnapshot => ({
  invoices: [fv()],
  readAt: NOW,
  complete: true,
  coversFrom: "2026-10-15",
  ...over,
});
const fresh = (over: Partial<SiigoIndexSnapshot> = {}): SiigoIndexRead => ({ state: "fresh", snapshot: snapshot(over) });
const far = () => createDeadline(60_000);

function clock(start = NOW) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("siigoIndexWindow", () => {
  it("starts one Colombia day before the Provet window and ends tomorrow (created_end is exclusive)", () => {
    expect(siigoIndexWindow(5, NOW)).toEqual({ start: "2026-10-15", end: "2026-10-22" });
  });

  it("uses Colombia days: 23:30 COT is still that day, so the end is the next one", () => {
    const lateCot = Date.parse("2026-10-22T04:30:00.000Z"); // 2026-10-21 23:30 COT
    expect(siigoIndexWindow(5, lateCot)).toEqual({ start: "2026-10-15", end: "2026-10-22" });
  });
});

describe("createSiigoInvoiceIndex — PC10 instance id", () => {
  it("the read log carries the instance id and no customer data", async () => {
    const info = vi.spyOn(console, "info");
    const reader = vi.fn<SiigoIndexReader>(async () => ({ invoices: [fv()], complete: true }));
    await createSiigoInvoiceIndex(reader, clock().now).read(5, far());
    const line = info.mock.calls.map((c) => String(c[0])).find((l) => l.includes("siigo_index_read"));
    expect(JSON.parse(line!).instance).toBe(INSTANCE_ID);
    expect(line).not.toContain(DOC);
  });
});

describe("createSiigoInvoiceIndex — cache", () => {
  it("ten polls 30 s apart → one Siigo read", async () => {
    const c = clock();
    const reader = vi.fn<SiigoIndexReader>(async () => ({ invoices: [fv()], complete: true }));
    const index = createSiigoInvoiceIndex(reader, c.now);
    for (let i = 0; i < 10; i++) {
      const read = await index.read(5, far());
      expect(read.state).toBe("fresh");
      expect(read.snapshot?.invoices).toHaveLength(1);
      c.advance(30_000);
    }
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reader).toHaveBeenCalledWith({ start: "2026-10-15", end: "2026-10-22" }, expect.anything());
  });

  it("reads again once the TTL has passed", async () => {
    const c = clock();
    const reader = vi.fn<SiigoIndexReader>(async () => ({ invoices: [], complete: true }));
    const index = createSiigoInvoiceIndex(reader, c.now);
    await index.read(5, far());
    c.advance(SIIGO_INDEX_TTL_MS);
    await index.read(5, far());
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("concurrent polls share one read (single-flight)", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const reader = vi.fn<SiigoIndexReader>(async () => {
      await gate;
      return { invoices: [fv()], complete: true };
    });
    const index = createSiigoInvoiceIndex(reader);
    const reads = Array.from({ length: 5 }, () => index.read(5, far()));
    release();
    const done = await Promise.all(reads);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(done.every((r) => r.state === "fresh")).toBe(true);
  });

  it("another sync window is another key", async () => {
    const reader = vi.fn<SiigoIndexReader>(async () => ({ invoices: [], complete: true }));
    const index = createSiigoInvoiceIndex(reader);
    await index.read(5, far());
    await index.read(7, far());
    expect(reader).toHaveBeenCalledTimes(2);
  });
});

describe("createSiigoInvoiceIndex — Siigo down", () => {
  it("no index yet → unavailable, never throws", async () => {
    const index = createSiigoInvoiceIndex(async () => {
      throw new SiigoApiError("service_unavailable", "caído");
    });
    expect(await index.read(5, far())).toEqual({ state: "unavailable", snapshot: null });
  });

  it("does not retry before SIIGO_INDEX_RETRY_MS: an outage costs one read per minute", async () => {
    const c = clock();
    const reader = vi.fn<SiigoIndexReader>(async () => {
      throw new SiigoApiError("default", "HTTP 500", 500);
    });
    const index = createSiigoInvoiceIndex(reader, c.now);
    for (let i = 0; i < 4; i++) {
      await index.read(5, far());
      c.advance(10_000);
    }
    expect(reader).toHaveBeenCalledTimes(1);
    c.advance(SIIGO_INDEX_RETRY_MS);
    await index.read(5, far());
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it("after a good read, a failure serves the last good index as stale", async () => {
    const c = clock();
    let fail = false;
    const reader = vi.fn<SiigoIndexReader>(async () => {
      if (fail) throw new SiigoApiError("default", "HTTP 429", 429);
      return { invoices: [fv()], complete: true };
    });
    const index = createSiigoInvoiceIndex(reader, c.now);
    await index.read(5, far());
    fail = true;
    c.advance(SIIGO_INDEX_TTL_MS);
    const read = await index.read(5, far());
    expect(read.state).toBe("stale");
    expect(read.snapshot?.readAt).toBe(NOW);
    expect(read.snapshot?.invoices).toHaveLength(1);
  });

  it("the last good index is not served past SIIGO_INDEX_MAX_STALE_MS", async () => {
    const c = clock();
    let fail = false;
    const reader = vi.fn<SiigoIndexReader>(async () => {
      if (fail) throw new SiigoApiError("service_unavailable", "caído");
      return { invoices: [fv()], complete: true };
    });
    const index = createSiigoInvoiceIndex(reader, c.now);
    await index.read(5, far());
    fail = true;
    c.advance(SIIGO_INDEX_MAX_STALE_MS - 1);
    expect((await index.read(5, far())).state).toBe("stale");
    c.advance(1);
    expect(await index.read(5, far())).toEqual({ state: "unavailable", snapshot: null });
  });

  it("recovers: the next good read after the retry delay is fresh again", async () => {
    const c = clock();
    let fail = true;
    const reader = vi.fn<SiigoIndexReader>(async () => {
      if (fail) throw new Error("socket");
      return { invoices: [], complete: true };
    });
    const index = createSiigoInvoiceIndex(reader, c.now);
    expect((await index.read(5, far())).state).toBe("unavailable");
    fail = false;
    c.advance(SIIGO_INDEX_RETRY_MS);
    expect((await index.read(5, far())).state).toBe("fresh");
  });

  it("a poll that runs out of its own time while joining does not mark Siigo as failed", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const reader = vi.fn<SiigoIndexReader>(async () => {
      await gate;
      return { invoices: [fv()], complete: true };
    });
    const index = createSiigoInvoiceIndex(reader);
    const leader = index.read(5, far());
    expect(await index.read(5, createDeadline(0))).toEqual({ state: "unavailable", snapshot: null });
    release();
    expect((await leader).state).toBe("fresh");
    expect(reader).toHaveBeenCalledTimes(1);
  });
});

describe("readSiigoInvoiceWindow", () => {
  const page = (n: number, start = 0) => ({
    results: Array.from({ length: n }, (_, i) => ({
      name: `FV-3-${start + i}`,
      customer: { identification: DOC },
      total: 1000,
      date: "2026-10-20",
      observations: "",
    })),
  });
  let fetchMock: ReturnType<typeof vi.fn>;
  const window = { start: "2026-10-15", end: "2026-10-22" };

  beforeEach(() => {
    process.env.SIIGO_API_BASE_URL = "https://api.siigo.com";
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const respond = (...bodies: unknown[]) => {
    for (const b of bodies) fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(b), { status: 200 }));
  };

  it("reads pages in order until a short page, with created_start/created_end and page_size=100", async () => {
    respond(page(100), page(95, 100));
    const out = await readSiigoInvoiceWindow(window, far());
    expect(out.complete).toBe(true);
    expect(out.invoices).toHaveLength(195);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toContain("/v1/invoices?created_start=2026-10-15&created_end=2026-10-22&page=1&page_size=100");
    expect(urls[1]).toContain("page=2&page_size=100");
    expect(getSiigoAccessToken).toHaveBeenCalled();
  });

  it("stops at SIIGO_INDEX_MAX_PAGES with the last page still full → complete: false (truncated)", async () => {
    respond(...Array.from({ length: SIIGO_INDEX_MAX_PAGES + 1 }, (_, i) => page(100, i * 100)));
    const out = await readSiigoInvoiceWindow(window, far());
    expect(out.complete).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(SIIGO_INDEX_MAX_PAGES);
  });

  it("a non-2xx page throws (no partial index)", async () => {
    respond(page(100));
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    await expect(readSiigoInvoiceWindow(window, far())).rejects.toBeInstanceOf(SiigoApiError);
  });

  it("a page without results throws invalid_payload", async () => {
    respond({ pagination: {} });
    await expect(readSiigoInvoiceWindow(window, far())).rejects.toMatchObject({ code: "invalid_payload" });
  });
});

describe("toIndexedInvoice", () => {
  it("maps the listing fields F.5 needs", () => {
    expect(
      toIndexedInvoice({ name: "FV-3-1", customer: { identification: "900123456" }, total: 1500.5, date: "2026-10-20", observations: "x" }),
    ).toEqual({ name: "FV-3-1", customerIdentification: "900123456", total: 1500.5, date: "2026-10-20", observations: "x" });
  });

  it("malformed fields become empty values F.5 counts as unreadable", () => {
    const bad = toIndexedInvoice({ name: 7, customer: null, total: "90000", date: null });
    expect(bad.customerIdentification).toBe("");
    expect(Number.isNaN(bad.total)).toBe(true);
    expect(toIndexedInvoice("garbage")).toMatchObject({ name: "", customerIdentification: "" });
  });
});

describe("externalMatchesFor", () => {
  it("the measured case → one", () => {
    const { byRow, meta } = externalMatchesFor([row()], fresh());
    expect(byRow.get("16471")).toEqual({ kind: "one", name: "FV-3-19861" });
    expect(meta).toEqual({ state: "fresh", complete: true, unreadable: 0, readAt: new Date(NOW).toISOString() });
  });

  it("a complete index with nothing → none", () => {
    expect(externalMatchesFor([row()], fresh({ invoices: [] })).byRow.get("16471")).toEqual({ kind: "none" });
  });

  it("no index → every row null (not checked), the meta says unavailable", () => {
    const { byRow, meta } = externalMatchesFor([row(), row({ id: "2" })], { state: "unavailable", snapshot: null });
    expect([...byRow.values()]).toEqual([null, null]);
    expect(meta).toEqual({ state: "unavailable", complete: null, unreadable: null, readAt: null });
  });

  it("truncated listing → none becomes null and one becomes many, never «sin coincidencias»", () => {
    const { byRow, meta } = externalMatchesFor(
      [row(), row({ id: "2", identificationNumber: "55555" })],
      fresh({ complete: false }),
    );
    expect(meta.complete).toBe(false);
    expect(byRow.get("16471")).toEqual({ kind: "many", names: ["FV-3-19861"] });
    expect(byRow.get("2")).toBeNull();
  });

  it("an unreadable FV only takes the verdict of the rows it could belong to", () => {
    const { byRow, meta } = externalMatchesFor(
      [row(), row({ id: "2", identificationNumber: "55555" })],
      fresh({ invoices: [fv(), fv({ name: "FV-3-2", customerIdentification: "55555", date: "ayer" })] }),
    );
    expect(meta).toMatchObject({ complete: true, unreadable: 1 });
    expect(byRow.get("2")).toBeNull();
    expect(byRow.get("16471")).toEqual({ kind: "one", name: "FV-3-19861" });
  });

  it("an unreadable FV of a NIT with its DV reaches the NIT row without it", () => {
    const nit = row({ identificationType: "NIT", identificationNumber: "900123456", total: 5 });
    const bad = fv({ name: "FV-3-2", customerIdentification: "9001234568", total: NaN });
    expect(externalMatchesFor([nit], fresh({ invoices: [bad] })).byRow.get("16471")).toBeNull();
  });

  it("an unreadable FV without a document (or a generic one) could be anyone's: every row unchecked", () => {
    for (const doc of ["", "222222222222"]) {
      const { byRow } = externalMatchesFor(
        [row(), row({ id: "2", identificationNumber: "55555" })],
        fresh({ invoices: [fv(), fv({ name: "FV-3-2", customerIdentification: doc, total: NaN })] }),
      );
      expect(byRow.get("2")).toBeNull();
      expect(byRow.get("16471")).toEqual({ kind: "many", names: ["FV-3-19861"] });
    }
  });

  it("an app-made FV is excluded even when unreadable", () => {
    const appMade = fv({ total: NaN, observations: buildEmissionMarker("abc123") });
    const { byRow, meta } = externalMatchesFor([row()], fresh({ invoices: [appMade] }));
    expect(meta.unreadable).toBe(0);
    expect(byRow.get("16471")).toEqual({ kind: "none" });
  });

  it("a row finalized at or after readAt is not checked: its FV may not be in the snapshot yet", () => {
    const later = row({ finalizedAt: new Date(NOW).toISOString(), identificationNumber: "55555" });
    expect(externalMatchesFor([later], fresh()).byRow.get("16471")).toBeNull();
    const laterOne = row({ finalizedAt: new Date(NOW + 60_000).toISOString() });
    expect(externalMatchesFor([laterOne], fresh({ invoices: [fv({ date: "2026-10-21" })] })).byRow.get("16471")).toEqual({
      kind: "many",
      names: ["FV-3-19861"],
    });
  });

  it("a row finalized before the index covers it (finalization day − 1 < coversFrom) → not checked", () => {
    const old = row({ finalizedAt: "2026-10-15T15:00:00.000Z", identificationNumber: "55555" }); // 10:00 COT on coversFrom
    expect(externalMatchesFor([old], fresh()).byRow.get("16471")).toBeNull();
    const edge = row({ finalizedAt: "2026-10-16T15:00:00.000Z", identificationNumber: "55555" });
    expect(externalMatchesFor([edge], fresh()).byRow.get("16471")).toEqual({ kind: "none" });
  });

  it("a row without a finalization instant is never «none»", () => {
    expect(externalMatchesFor([row({ finalizedAt: null, identificationNumber: "55555" })], fresh()).byRow.get("16471")).toBeNull();
  });

  it("passes every row to F.5: yesterday's twin sale makes today's ambiguous", () => {
    const yesterday = row({ id: "A", finalizedAt: "2026-10-19T20:00:00.000Z" });
    const today = row({ id: "B" });
    const { byRow } = externalMatchesFor([yesterday, today], fresh({ invoices: [fv({ date: "2026-10-19", name: "FV-3-1" }), fv()] }));
    expect(byRow.get("B")?.kind).toBe("many");
  });

  it("NIT rows match with or without DV; app-made FVs (FEV:) are excluded", () => {
    const nit = row({ identificationType: "NIT", identificationNumber: "900123456" });
    const withDv = fv({ customerIdentification: "9001234568" });
    expect(externalMatchesFor([nit], fresh({ invoices: [withDv] })).byRow.get("16471")).toEqual({ kind: "one", name: "FV-3-19861" });
    const appMade = fv({ observations: `Consulta Provet #16471 · ${buildEmissionMarker("abc123")}` });
    expect(externalMatchesFor([row()], fresh({ invoices: [appMade] })).byRow.get("16471")).toEqual({ kind: "none" });
  });

  it("a stale index is used, and the meta says stale with its age", () => {
    const { byRow, meta } = externalMatchesFor([row()], { state: "stale", snapshot: snapshot({ readAt: NOW - 600_000 }) });
    expect(byRow.get("16471")?.kind).toBe("one");
    expect(meta).toEqual({ state: "stale", complete: true, unreadable: 0, readAt: new Date(NOW - 600_000).toISOString() });
  });
});
