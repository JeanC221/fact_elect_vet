import { afterEach, describe, expect, it, vi } from "vitest";
import { requestOutsideMark, requestOutsideUnmark } from "@/services/creditNoteOutsideMarkClient";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
afterEach(() => vi.unstubAllGlobals());

describe("creditNoteOutsideMarkClient", () => {
  it("marcar: POST con el id y, si hay, el número de Siigo recortado", async () => {
    const calls: Array<[string, RequestInit]> = [];
    vi.stubGlobal("fetch", (async (url: string, init: RequestInit) => { calls.push([url, init]); return json(200, { markedAt: "x" }); }) as never);
    expect(await requestOutsideMark("29394", "  NC-1-5 ")).toEqual({ ok: true });
    expect(await requestOutsideMark("29394", "   ")).toEqual({ ok: true });
    expect(calls[0][0]).toBe("/api/credit-note-outside-marks");
    expect(calls[0][1].method).toBe("POST");
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ provetCreditNoteId: "29394", siigoNumber: "NC-1-5" });
    expect(JSON.parse(String(calls[1][1].body))).toEqual({ provetCreditNoteId: "29394" });
  });
  it("deshacer: DELETE con el id en la URL", async () => {
    const calls: Array<[string, RequestInit]> = [];
    vi.stubGlobal("fetch", (async (url: string, init: RequestInit) => { calls.push([url, init]); return json(200, { unmarked: true }); }) as never);
    expect(await requestOutsideUnmark("29394")).toEqual({ ok: true });
    expect(calls[0][0]).toBe("/api/credit-note-outside-marks?provetCreditNoteId=29394");
    expect(calls[0][1].method).toBe("DELETE");
  });
  it("el mensaje del servidor llega tal cual; sin cuerpo o sin red ⇒ texto en español, nunca un código", async () => {
    vi.stubGlobal("fetch", (async () => json(503, { error: { code: "database_unavailable", message: "No se pudo marcar: la base de datos no respondió." } })) as never);
    expect(await requestOutsideMark("1", "")).toEqual({ ok: false, message: "No se pudo marcar: la base de datos no respondió." });
    vi.stubGlobal("fetch", (async () => { throw new TypeError("Failed to fetch"); }) as never);
    const r = await requestOutsideMark("1", "");
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("Failed to fetch");
  });
});
