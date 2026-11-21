// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useConsultationQueue } from "@/hooks/useConsultationQueue";

/** «Volver a la lista» con un sondeo de Provet en curso: ese sondeo puede traer el estado de antes, así que el refresco pedido no se pierde. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Api = ReturnType<typeof useConsultationQueue>;
let api: Api;
function Probe() { api = useConsultationQueue(); return null; }

const body = { rows: [], meta: { queueState: "ok", syncWindowDays: 7 } };
afterEach(() => { vi.unstubAllGlobals(); });

describe("useConsultationQueue — refresco pedido con un sondeo en curso", () => {
  it("corre otro sondeo completo al terminar el que estaba en vuelo (antes se descartaba)", async () => {
    const releases: Array<() => void> = [];
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      releases.push(() => resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })));
    }));
    vi.stubGlobal("fetch", fetchMock);
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => { root.render(createElement(Probe)); });
    expect(fetchMock).toHaveBeenCalledTimes(1); // carga inicial, aún en vuelo
    await act(async () => { void api.handleRefresh(); }); // el usuario devuelve una factura a la lista
    expect(fetchMock).toHaveBeenCalledTimes(1); // no apila una segunda petición encima
    await act(async () => { releases[0](); });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2)); // pero sí la repite al terminar
    await act(async () => { releases[1]?.(); });
    await act(async () => { root.unmount(); });
  });
});
