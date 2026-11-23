import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  EditLockController,
  editLockPath,
  releaseBeaconUrl,
  type EditLockDeps,
  type EditLockResponse,
  type EditLockSnapshot,
} from "./editLockController";
import { EditLockNotice } from "@/components/EditLockNotice";

const DEVICE = "a".repeat(32);
const HELD: EditLockResponse = { ok: true, data: { held: true, heartbeatSeconds: 30 } };
const OTHER: EditLockResponse = {
  ok: true,
  data: { held: false, holder: { role: "employee", since: "2026-10-05T15:30:00.000Z", until: "2026-10-05T15:31:30.000Z" } },
};

function setup(responses: Array<EditLockResponse | Error> = [HELD]) {
  let visible = true;
  const calls: Array<{ path: string; method: string; headers: Record<string, string>; body?: unknown }> = [];
  const beacons: string[] = [];
  const queue = [...responses];
  const deps: EditLockDeps = {
    deviceId: () => DEVICE,
    request: vi.fn(async (path, init) => {
      calls.push({ path, method: init.method, headers: init.headers, body: init.body });
      if (init.method === "DELETE") return { ok: true, data: { released: true } };
      const next = queue.length > 1 ? queue.shift()! : queue[0];
      if (next instanceof Error) throw next;
      return next;
    }),
    beacon: (url) => { beacons.push(url); return true; },
    isVisible: () => visible,
  };
  const states: EditLockSnapshot[] = [];
  const controller = new EditLockController(deps, (s) => states.push(s));
  return {
    controller, calls, beacons, states,
    posts: () => calls.filter((c) => c.method === "POST"),
    setVisible: (v: boolean) => { visible = v; },
    status: () => controller.getSnapshot().status,
    respond: (...r: Array<EditLockResponse | Error>) => { queue.length = 0; queue.push(...r); },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("EditLockController", () => {
  it("acquires on open with the workstation header and no body", async () => {
    const t = setup();
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toEqual([{ path: editLockPath("C-1"), method: "POST", headers: { "X-Device-Id": DEVICE }, body: undefined }]);
    expect(t.status()).toBe("held");
  });

  it("renews every 30 s while the drawer is open", async () => {
    const t = setup();
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(30_000 * 3);
    expect(t.posts()).toHaveLength(4);
  });

  it("skips heartbeats while the tab is hidden and renews as soon as it is visible again", async () => {
    const t = setup();
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    t.setVisible(false);
    await vi.advanceTimersByTimeAsync(30_000 * 4);
    expect(t.posts()).toHaveLength(1);
    t.setVisible(true);
    t.controller.visibilityChanged();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.posts()).toHaveLength(2);
  });

  it("stops renewing and releases (DELETE) on close", async () => {
    const t = setup();
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    t.controller.close();
    await vi.advanceTimersByTimeAsync(30_000 * 3);
    expect(t.posts()).toHaveLength(1);
    expect(t.calls.at(-1)).toMatchObject({ method: "DELETE", path: editLockPath("C-1"), headers: { "X-Device-Id": DEVICE } });
    expect(t.status()).toBe("idle");
  });

  it("pagehide sends a beacon with the id in the query and stops the timer", async () => {
    const t = setup();
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    t.controller.pageHide();
    await vi.advanceTimersByTimeAsync(30_000 * 2);
    expect(t.beacons).toEqual([releaseBeaconUrl("C-1", DEVICE)]);
    expect(t.beacons[0]).toBe(`/api/consultations/C-1/editing?release=1&deviceId=${DEVICE}`);
    expect(t.posts()).toHaveLength(1);
  });

  it("PC7: the holder keeps `sameUser` only when the server sent a literal true", async () => {
    const withSame = (sameUser: unknown): EditLockResponse => ({
      ok: true,
      data: { held: false, holder: { role: "employee", since: "2026-10-05T15:30:00.000Z", until: "2026-10-05T15:31:30.000Z", sameUser } },
    });
    for (const [sent, kept] of [[true, true], [false, undefined], ["true", undefined], [1, undefined], [undefined, undefined]] as const) {
      const t = setup([withSame(sent)]);
      t.controller.open("C-1");
      await vi.advanceTimersByTimeAsync(0);
      expect(t.controller.getSnapshot().holder?.sameUser).toBe(kept);
    }
  });

  it("another workstation holds it: status other with the holder, takeover re-posts", async () => {
    const t = setup([OTHER]);
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.status()).toBe("other");
    expect(t.controller.getSnapshot().holder?.role).toBe("employee");
    t.respond(HELD);
    t.controller.takeover();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.posts().at(-1)?.body).toEqual({ takeover: true });
    expect(t.status()).toBe("held");
  });

  it("losing the lock after holding it is reported as lost, not other", async () => {
    const t = setup([HELD]);
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    t.respond(OTHER);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.status()).toBe("lost");
    t.controller.dismissNotice();
    expect(t.status()).toBe("idle");
  });

  it("a network error or 503 gives a notice (unknown), never an exception", async () => {
    const t = setup([new TypeError("offline")]);
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.status()).toBe("unknown");
    t.respond({ ok: false, data: { error: { code: "edit_lock_unavailable" } } });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.status()).toBe("unknown");
    t.respond(HELD);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.status()).toBe("held");
  });

  it("a failed check does not erase a known «otro puesto» warning", async () => {
    const t = setup([OTHER]);
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    t.respond(new TypeError("offline"));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.status()).toBe("other");
  });

  it("a response that arrives after close is dropped and its lock released", async () => {
    let resolve!: (r: EditLockResponse) => void;
    const t = setup();
    (t.controller as unknown as { deps: EditLockDeps }).deps.request = vi.fn((_path: string, init: { method: string }) =>
      init.method === "DELETE" ? Promise.resolve({ ok: true, data: {} }) : new Promise<EditLockResponse>((r) => { resolve = r; }),
    ) as EditLockDeps["request"];
    t.controller.open("C-1");
    t.controller.close();
    resolve(HELD);
    await vi.advanceTimersByTimeAsync(0);
    expect(t.status()).toBe("idle");
    const deletes = vi.mocked((t.controller as unknown as { deps: EditLockDeps }).deps.request).mock.calls.filter((c) => c[1].method === "DELETE");
    expect(deletes).toHaveLength(2);
  });

  it("a request still in flight for the previous drawer does not block the next one", async () => {
    const t = setup();
    const deps = (t.controller as unknown as { deps: EditLockDeps }).deps;
    const real = deps.request;
    let first = true;
    deps.request = vi.fn((path: string, init: Parameters<EditLockDeps["request"]>[1]) =>
      first && init.method === "POST" ? ((first = false), new Promise<EditLockResponse>(() => {})) : real(path, init),
    ) as EditLockDeps["request"];
    t.controller.open("C-1"); // never answers
    t.controller.open("C-2");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.status()).toBe("held");
  });

  it("switching consultation releases the previous one first", async () => {
    const t = setup();
    t.controller.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    t.controller.open("C-2");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `POST ${editLockPath("C-1")}`,
      `DELETE ${editLockPath("C-1")}`,
      `POST ${editLockPath("C-2")}`,
    ]);
  });
});

describe("EditLockNotice", () => {
  const render = (status: EditLockSnapshot["status"], holder: EditLockSnapshot["holder"] = null) =>
    renderToStaticMarkup(createElement(EditLockNotice, { status, holder, onClose: () => {}, onTakeover: () => {}, onDismiss: () => {} }));

  it("other: offers Cerrar and La facturo yo (E-05)", () => {
    const html = render("other", { role: "employee", since: "2026-10-05T15:30:00.000Z", until: "2026-10-05T15:31:30.000Z" });
    expect(html).toContain("otro puesto (recepción) desde 10:30");
    expect(html).toContain("Cerrar");
    expect(html).toContain("La facturo yo");
    expect(html).not.toContain("Continuar de todos modos");
  });
  it("names the holder when the server sends a name, and says «otro puesto» when it does not", () => {
    const named = { role: "employee" as const, name: "Andrea", since: "2026-10-05T15:30:00.000Z", until: "2026-10-05T15:31:30.000Z" };
    expect(render("other", named)).toContain("Andrea tiene abierta esta consulta desde 10:30");
    expect(render("lost", named)).toContain("Andrea tomó esta consulta desde 10:30");
    expect(render("other", { ...named, name: undefined })).toContain("otro puesto (recepción)");
    expect(render("other", named)).toContain("Si las dos la emiten, solo vale la primera; la segunda queda bloqueada.");
  });
  it("lost and unknown: informative, dismissable, no takeover", () => {
    expect(render("lost")).toContain("tomó esta consulta");
    expect(render("unknown")).toContain("No se pudo comprobar");
    expect(render("unknown")).toContain("Puede seguir; si tiene dudas, pregunte a sus compañeros antes de emitir.");
    expect(render("unknown")).not.toContain("La facturo yo");
  });
  it("held and idle render nothing", () => {
    expect(render("held")).toBe("");
    expect(render("idle")).toBe("");
  });
});

describe("two tabs of the same browser (M.7, §16.3-D)", () => {
  /** A fake server with the real rule: a DELETE releases only the caller's own lock. */
  function fakeServer() {
    const locks = new Map<string, { by: string; name: string }>();
    const request: EditLockDeps["request"] = async (path, init) => {
      const by = init.headers["X-Device-Id"];
      const id = decodeURIComponent(path.split("/")[3]);
      const cur = locks.get(id);
      if (init.method === "DELETE") {
        if (cur?.by === by) locks.delete(id);
        return { ok: true, data: { released: cur?.by === by } };
      }
      const takeover = (init.body as { takeover?: boolean } | undefined)?.takeover === true;
      if (cur === undefined || cur.by === by || takeover) {
        locks.set(id, { by, name: "Andrea" });
        return { ok: true, data: { held: true, heartbeatSeconds: 30 } };
      }
      return {
        ok: true,
        data: { held: false, holder: { role: "employee", name: cur.name, since: "2026-10-05T15:30:00.000Z", until: "2026-10-05T15:31:30.000Z" } },
      };
    };
    const tab = (deviceId: string) =>
      new EditLockController({ deviceId: () => deviceId, request, beacon: () => true, isVisible: () => true }, () => {});
    return { locks, tab };
  }

  it("the second tab is warned (with the holder's name) and the first stays held", async () => {
    const s = fakeServer();
    const a = s.tab("a".repeat(32));
    const b = s.tab("b".repeat(32));
    a.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    b.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    expect(a.getSnapshot().status).toBe("held");
    expect(b.getSnapshot().status).toBe("other");
    expect(b.getSnapshot().holder?.name).toBe("Andrea");
  });

  it("closing the second tab does not release the lock the first one holds", async () => {
    const s = fakeServer();
    const a = s.tab("a".repeat(32));
    const b = s.tab("b".repeat(32));
    a.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    b.open("C-1");
    await vi.advanceTimersByTimeAsync(0);
    b.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.locks.get("C-1")?.by).toBe("a".repeat(32));
    a.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.locks.has("C-1")).toBe(false);
  });
});
