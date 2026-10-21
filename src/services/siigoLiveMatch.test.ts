import { describe, it, expect } from "vitest";
import { computeNitCheckDigit } from "@/mappers/nitCheckDigit";
import { ExternalCheckUnavailableError, findExternalMatches, LIVE_MATCH_MAX_PAGES, type LiveMatchQuery } from "./siigoLiveMatch";

const base: LiveMatchQuery = { customerIdentification: "1012345600", isNit: false, totals: [90000], finalizedAt: null };
const fv = (name: string, identification: string, over: Record<string, unknown> = {}) => ({
  name, customer: { identification }, total: 90000, date: "2026-10-20", observations: "", ...over,
});

/** Fake Siigo keyed by the `customer_identification` of the path. */
function siigo(byDoc: Record<string, unknown[]>) {
  const paths: string[] = [];
  const get = async (path: string) => {
    paths.push(path);
    const doc = new URLSearchParams(path.split("?")[1]).get("customer_identification") ?? "";
    return { results: byDoc[doc] ?? [] };
  };
  return { get, paths };
}

describe("findExternalMatches (F.8)", () => {
  it("one GET for a cédula; the match carries only number, day and total", async () => {
    const { get, paths } = siigo({ "1012345600": [fv("FV-3-19861", "1012345600")] });
    expect(await findExternalMatches(base, get)).toEqual([{ name: "FV-3-19861", date: "2026-10-20", total: 90000 }]);
    expect(paths).toHaveLength(1);
    expect(paths[0]).not.toContain("created_start");
  });

  it("a NIT is searched with and without its DV, and either FV matches", async () => {
    const nit = "900123456";
    const withDv = nit + computeNitCheckDigit(nit);
    const { get, paths } = siigo({ [withDv]: [fv("FV-3-2", withDv)], [nit]: [fv("FV-3-1", nit)] });
    const found = await findExternalMatches({ ...base, customerIdentification: nit, isNit: true }, get);
    expect(found.map((m) => m.name)).toEqual(["FV-3-1", "FV-3-2"]);
    expect(paths.map((p) => new URLSearchParams(p.split("?")[1]).get("customer_identification"))).toEqual([nit, withDv]);
  });

  it("either total matches (Provet's and the payload's), deduplicated", async () => {
    const { get } = siigo({ "1012345600": [fv("FV-3-1", "1012345600", { total: 70000 }), fv("FV-3-2", "1012345600")] });
    const found = await findExternalMatches({ ...base, totals: [90000, 70000, 90000] }, get);
    expect(found.map((m) => m.name)).toEqual(["FV-3-1", "FV-3-2"]);
  });

  it("only the customer filter (combined date filters are not measured); the ±1 day rule is applied here", async () => {
    const { get, paths } = siigo({ "1012345600": [fv("FV-3-1", "1012345600"), fv("FV-3-2", "1012345600", { date: "2026-10-22" })] });
    const found = await findExternalMatches({ ...base, finalizedAt: "2026-10-20T22:30:00-05:00" }, get);
    expect(found.map((m) => m.name)).toEqual(["FV-3-1"]);
    expect(paths[0]).not.toMatch(/created_|date_/);
  });

  it("a passport keeps its letters: searched as sent, and «123456» of another person never matches it", async () => {
    const { get, paths } = siigo({ AB123456: [fv("FV-3-1", "AB123456"), fv("FV-3-2", "123456")] });
    const found = await findExternalMatches({ ...base, customerIdentification: "AB123456" }, get);
    expect(found.map((m) => m.name)).toEqual(["FV-3-1"]);
    expect(paths[0]).toContain("customer_identification=AB123456&");
  });

  it("a document with nothing comparable → not checkable (503), never «nothing found»", async () => {
    const { get, paths } = siigo({});
    await expect(findExternalMatches({ ...base, customerIdentification: "--" }, get)).rejects.toMatchObject({ reason: "unreadable" });
    expect(paths).toHaveLength(0);
  });

  it("an FV the dialog could not show (name over 60 characters) → unreadable, not a 400", async () => {
    const { get } = siigo({ "1012345600": [fv("FV-3-" + "9".repeat(60), "1012345600")] });
    await expect(findExternalMatches(base, get)).rejects.toMatchObject({ reason: "unreadable" });
  });

  it("a day with spaces around it is shown trimmed", async () => {
    const { get } = siigo({ "1012345600": [fv("FV-3-1", "1012345600", { date: " 2026-10-20 " })] });
    expect(await findExternalMatches(base, get)).toEqual([{ name: "FV-3-1", date: "2026-10-20", total: 90000 }]);
  });

  it("stops at the first short page; a full last page is «truncated», never «nothing found»", async () => {
    const full = Array.from({ length: 100 }, (_, i) => fv(`FV-3-${i}`, "1012345600", { total: 1 }));
    const pages: string[] = [];
    const get = async (path: string) => {
      pages.push(path);
      return { results: full };
    };
    await expect(findExternalMatches(base, get)).rejects.toMatchObject({ reason: "truncated" });
    expect(pages).toHaveLength(LIVE_MATCH_MAX_PAGES);
  });

  it("a failed read or a page without `results` → read_failed", async () => {
    await expect(findExternalMatches(base, async () => { throw new Error("boom"); })).rejects.toBeInstanceOf(ExternalCheckUnavailableError);
    await expect(findExternalMatches(base, async () => ({ data: [] }))).rejects.toMatchObject({ reason: "read_failed" });
  });

  it("an FV of this customer that cannot be read → unreadable (the answer is not trusted)", async () => {
    const { get } = siigo({ "1012345600": [fv("FV-3-1", "1012345600", { total: "90000" })] });
    await expect(findExternalMatches(base, get)).rejects.toMatchObject({ reason: "unreadable" });
  });

  it("app-made FVs (FEV: marker) never match", async () => {
    const { get } = siigo({ "1012345600": [fv("FV-3-1", "1012345600", { observations: "FEV:k1 Consulta Provet #7" })] });
    expect(await findExternalMatches(base, get)).toEqual([]);
  });
});
