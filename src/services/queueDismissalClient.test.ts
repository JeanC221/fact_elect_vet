import { afterEach, describe, expect, it, vi } from "vitest";
import { requestDismiss, requestRestore } from "@/services/queueDismissalClient";
import { QUEUE_DISMISSAL_EVENT } from "@/mappers/queueDismissClient";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function setup(fetchImpl: typeof fetch) {
  const events: string[] = [];
  const target = new EventTarget();
  target.addEventListener(QUEUE_DISMISSAL_EVENT, (e) => events.push((e as CustomEvent<{ id: string }>).detail.id));
  vi.stubGlobal("window", target);
  vi.stubGlobal("fetch", fetchImpl);
  return { events };
}

afterEach(() => vi.unstubAllGlobals());

describe("Plan V · V3.4 — queueDismissalClient", () => {
  it("«Ya está en Siigo»: POST con la clave en el cuerpo y, guardado, avisa a la cola (evento)", async () => {
    const calls: Array<[string, RequestInit]> = [];
    const { events } = setup((async (url: string, init: RequestInit) => { calls.push([url, init]); return json(200, { documentKey: "11260004509" }); }) as never);
    expect(await requestDismiss("11260004509")).toEqual({ ok: true });
    expect(calls[0][0]).toBe("/api/queue-dismissals");
    expect(calls[0][1].method).toBe("POST");
    expect(JSON.parse(String(calls[0][1].body))).toEqual({ documentKey: "11260004509" });
    expect(events).toEqual(["11260004509"]);
  });

  it("«Volver a la lista»: DELETE con la clave en la URL", async () => {
    const calls: Array<[string, RequestInit]> = [];
    const { events } = setup((async (url: string, init: RequestInit) => { calls.push([url, init]); return json(200, { alreadyRestored: true }); }) as never);
    expect(await requestRestore("11260004509")).toEqual({ ok: true });
    expect(calls[0][0]).toBe("/api/queue-dismissals?documentKey=11260004509");
    expect(calls[0][1].method).toBe("DELETE");
    expect(events).toEqual(["11260004509"]);
  });

  it("un rechazo del servidor devuelve su mensaje en español y NO avisa a la cola", async () => {
    const { events } = setup((async () => json(409, { error: { code: "queue_row_claimed", message: "Esta factura ya la tiene la app." } })) as never);
    expect(await requestDismiss("11260004509")).toEqual({ ok: false, message: "Esta factura ya la tiene la app." });
    expect(events).toEqual([]);
  });

  it("sin red: mensaje humano, sin evento (falla en voz alta, nunca «guardado»)", async () => {
    const { events } = setup((async () => { throw new TypeError("Failed to fetch"); }) as never);
    const r = await requestRestore("11260004509");
    expect(r.ok).toBe(false);
    expect(events).toEqual([]);
  });

  it("200 sin cuerpo JSON no cuenta como guardado", async () => {
    setup((async () => new Response("", { status: 200 })) as never);
    expect((await requestDismiss("11260004509")).ok).toBe(false);
  });
});
