import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEVICE_ID_PATTERN } from "@/mappers/deviceId";
import { DEVICE_ID_KEY, getDeviceId, getTabId, resetDeviceIdMemory } from "./deviceIdStorage";

function stubWindow(storage: Pick<Storage, "getItem" | "setItem">) {
  vi.stubGlobal("window", { localStorage: storage });
}

beforeEach(() => resetDeviceIdMemory());
afterEach(() => vi.unstubAllGlobals());

describe("getDeviceId", () => {
  it("mints a valid id once and reuses it", () => {
    const store = new Map<string, string>();
    stubWindow({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
    const a = getDeviceId();
    expect(a).toMatch(DEVICE_ID_PATTERN);
    expect(store.get(DEVICE_ID_KEY)).toBe(a);
    expect(getDeviceId()).toBe(a);
  });

  it("replaces a stored value that fails the pattern", () => {
    const store = new Map([[DEVICE_ID_KEY, "NOT-VALID"]]);
    stubWindow({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
    expect(getDeviceId()).toMatch(DEVICE_ID_PATTERN);
    expect(store.get(DEVICE_ID_KEY)).toMatch(DEVICE_ID_PATTERN);
  });

  it("localStorage throwing → one in-memory id, stable for the tab", () => {
    const boom = () => { throw new Error("blocked"); };
    stubWindow({ getItem: boom, setItem: boom });
    const a = getDeviceId();
    expect(a).toMatch(DEVICE_ID_PATTERN);
    expect(getDeviceId()).toBe(a);
  });
});

describe("getTabId", () => {
  it("is a valid id, stable for the page and never written to localStorage", () => {
    const store = new Map<string, string>();
    stubWindow({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
    const a = getTabId();
    expect(a).toMatch(DEVICE_ID_PATTERN);
    expect(getTabId()).toBe(a);
    expect(store.size).toBe(0);
  });

  it("differs from the device id and from the id of another page load", () => {
    const store = new Map<string, string>();
    stubWindow({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) });
    const first = getTabId();
    expect(first).not.toBe(getDeviceId());
    resetDeviceIdMemory(); // a reload: memory is gone, localStorage stays
    expect(getTabId()).not.toBe(first);
    expect(getDeviceId()).toBe(store.get(DEVICE_ID_KEY));
  });
});
