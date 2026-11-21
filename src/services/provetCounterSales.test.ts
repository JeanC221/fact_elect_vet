import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchCounterSales } from "./provetCounterSales";
import { ProvetApiError } from "./provetApi";

/**
 * V1.2 (docs/PLAN_VENTAS_MOSTRADOR.md) — lectura de ventas de mostrador:
 * Finalized por `invoice_date__gte`, borradores por `modified__gte`; clientes,
 * teléfonos y filas por lotes; truncado ⇒ error, nunca lista parcial.
 */
const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const B = "https://api.provet.test/api/0.1";
beforeEach(() => {
  process.env.PROVET_BASE_URL = "https://api.provet.test";
});
afterEach(() => {
  delete process.env.PROVET_BASE_URL;
  fetchMock.mockReset();
  vi.useRealTimers();
});

const res = (body: unknown, status = 200): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body, headers: { get: () => null } }) as unknown as Response;
const page = (results: unknown[], next: string | null = null) => ({ count: results.length, next, previous: null, results });

const inv = (id: string, over: Record<string, unknown> = {}) => ({
  id, url: `${B}/invoice/${id}/`, status: "3", total: 0, total_vat: 0, total_with_vat: 0,
  consultation: null, credit_note: false, countersale: true, original_consultation: null,
  client: `${B}/client/9${id}/`, invoice_number: `1126000000${id}`, invoice_date: "2026-11-19T15:00:00Z", ...over,
});
const row = (invoiceId: string) => ({ url: null, invoice: `${B}/invoice/${invoiceId}/`, item: "1", name: "x", sum_total: 100 });

/** Un Provet que contesta por ruta y filtro; `override` reemplaza una ruta. */
function tenant(data: { fin: unknown[]; drafts: unknown[]; rows?: unknown[]; clients?: unknown[]; phones?: unknown[] }) {
  fetchMock.mockImplementation(async (input: unknown) => {
    const u = new URL(String(input));
    const q = u.searchParams;
    if (u.pathname.endsWith("/invoice/")) return res(page(q.get("status__is") === "0" ? data.drafts : data.fin));
    if (u.pathname.endsWith("/invoicerow/")) return res(page(data.rows ?? []));
    if (u.pathname.endsWith("/client/")) return res(page(data.clients ?? []));
    if (u.pathname.endsWith("/phonenumber/")) return res(page(data.phones ?? []));
    throw new Error(`ruta inesperada ${u.pathname}`);
  });
}
const calls = () => fetchMock.mock.calls.map(([u]) => new URL(String(u)));

describe("fetchCounterSales — filtros", () => {
  it("pide Finalized con countersale__is, status__is=3 e invoice_date__gte (sin modified__gte)", async () => {
    tenant({ fin: [], drafts: [] });
    await fetchCounterSales("tok");
    const fin = calls().find((u) => u.searchParams.get("status__is") === "3")!;
    expect(fin.searchParams.get("countersale__is")).toBe("true");
    expect(fin.searchParams.get("invoice_date__gte")).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d\+00:00$/);
    expect(fin.searchParams.has("modified__gte")).toBe(false);
  });

  it("pide borradores con countersale__is, status__is=0 y modified__gte (sin invoice_date__gte)", async () => {
    tenant({ fin: [], drafts: [] });
    await fetchCounterSales("tok");
    const dr = calls().find((u) => u.searchParams.get("status__is") === "0")!;
    expect(dr.searchParams.get("countersale__is")).toBe("true");
    expect(dr.searchParams.get("modified__gte")).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d\+00:00$/);
    expect(dr.searchParams.has("invoice_date__gte")).toBe(false);
  });

  it("la ventana es la de la cola (mismo corte que `windowStart`)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-20T12:34:56Z"));
    tenant({ fin: [], drafts: [] });
    await fetchCounterSales("tok");
    for (const u of calls().filter((c) => c.pathname.endsWith("/invoice/"))) {
      expect(u.searchParams.get("invoice_date__gte") ?? u.searchParams.get("modified__gte")).toBe("2026-11-15 12:34+00:00");
    }
  });

  it("descarta del lado del cliente lo que no es venta de mostrador, NC ni del estado pedido (un filtro que Provet ignore cuesta bytes, no datos)", async () => {
    tenant({
      fin: [inv("1"), inv("2", { countersale: false }), inv("3", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/" }), inv("4", { status: "0" })],
      drafts: [inv("5", { status: "0", invoice_number: null }), inv("6", { status: "3" }), inv("7", { status: "0", countersale: false })],
    });
    const r = await fetchCounterSales("tok");
    expect(r.finalized.map((i) => i.id)).toEqual(["1"]);
    expect(r.drafts.map((i) => i.id)).toEqual(["5"]);
  });
});

describe("fetchCounterSales — hijos por lotes", () => {
  it("lee clientes, teléfonos y filas solo de lo encontrado, y filtra las filas por factura", async () => {
    tenant({
      fin: [inv("1"), inv("2")],
      drafts: [inv("3", { status: "0", invoice_number: null })],
      rows: [row("1"), row("2"), row("3"), row("99")],
      clients: [{ id: "91", firstname: "A" }],
      phones: [{ id: "1", client: `${B}/client/91/`, phone_number: "300" }],
    });
    const r = await fetchCounterSales("tok");
    const rowCall = calls().find((u) => u.pathname.endsWith("/invoicerow/"))!;
    expect(rowCall.searchParams.get("invoice__in")!.split(",").sort()).toEqual(["1", "2", "3"]);
    const clientCall = calls().find((u) => u.pathname.endsWith("/client/"))!;
    expect(clientCall.searchParams.get("id__in")!.split(",").sort()).toEqual(["91", "92", "93"]);
    expect(calls().some((u) => u.pathname.endsWith("/phonenumber/"))).toBe(true);
    expect(r.rows.map((x) => x.invoice)).toHaveLength(3);
    expect(r.clients).toHaveLength(1);
    expect(r.phones).toHaveLength(1);
  });

  it("sin ventas no pide filas, clientes ni teléfonos", async () => {
    tenant({ fin: [], drafts: [] });
    const r = await fetchCounterSales("tok");
    expect(r).toMatchObject({ finalized: [], drafts: [], rows: [], clients: [], phones: [] });
    expect(calls().map((u) => u.pathname.split("/").filter(Boolean).pop())).toEqual(["invoice", "invoice"]);
  });
});

describe("fetchCounterSales — truncado ⇒ error", () => {
  it("una cadena `next` que no termina lanza too_many_pages, no devuelve lo leído", async () => {
    fetchMock.mockImplementation(async () => res(page([inv("1")], `${B}/invoice/?page=2`)));
    await expect(fetchCounterSales("tok")).rejects.toMatchObject({ code: "too_many_pages" });
  });

  it("si las filas fallan, toda la lectura falla (nunca ventas sin filas)", async () => {
    fetchMock.mockImplementation(async (input: unknown) => {
      const u = new URL(String(input));
      if (u.pathname.endsWith("/invoice/")) return res(page(u.searchParams.get("status__is") === "3" ? [inv("1")] : []));
      if (u.pathname.endsWith("/invoicerow/")) return res({}, 500);
      return res(page([]));
    });
    await expect(fetchCounterSales("tok")).rejects.toBeInstanceOf(ProvetApiError);
  });

  it("más facturas que el techo de lotes lanza un error propio, no una lista parcial", async () => {
    const many = Array.from({ length: 4001 }, (_, i) => inv(String(i + 1)));
    tenant({ fin: many, drafts: [] });
    // Los tres lotes comparten techo: el primero en fallar nombra su recurso.
    await expect(fetchCounterSales("tok")).rejects.toMatchObject({ code: expect.stringMatching(/_batch_too_large$/) });
  });

  it("una venta sin `id` utilizable falla en voz alta (esquema Zod de Provet)", async () => {
    tenant({ fin: [{ ...inv("1"), countersale: undefined }], drafts: [] });
    await expect(fetchCounterSales("tok")).rejects.toMatchObject({ code: "parse_failed" });
  });
});
