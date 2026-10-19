import { DEVICE_ID_PATTERN, generateDeviceId } from "@/mappers/deviceId";

/** Same key family as the other browser-storage entries (`fact_vet.*`). */
export const DEVICE_ID_KEY = "fact_vet.deviceId";

/** Fallback when `localStorage` is unavailable: one id per tab, for the life of the page. */
let memoryId: string | null = null;

/** One id per page load (see `getTabId`). */
let tabId: string | null = null;

/** Test hook: forget the in-memory ids. */
export function resetDeviceIdMemory(): void {
  memoryId = null;
  tabId = null;
}

/**
 * M.7 (§16.3-D) — the soft edit lock's identity: new on every page load and kept
 * in memory only, so two tabs of the same browser are two «puestos» (each warns
 * the other, and closing one never releases the lock the other holds). The
 * queue reads send it too, so `editing.mine` means «this tab». Reloading a tab
 * counts as another puesto for ≤ 90 s: the old lock expires or `pagehide`
 * releases it. Advisory only, like `getDeviceId`.
 */
export function getTabId(): string {
  tabId ??= generateDeviceId();
  return tabId;
}

/**
 * Task 5.8 — this workstation's id for the soft edit lock (`X-Device-Id`).
 * Persisted in `localStorage` so every tab of a browser shares it (the lock itself uses `getTabId`); if
 * storage is blocked or throws, an in-memory id (per tab) is used instead. A
 * stored value that no longer matches `DEVICE_ID_PATTERN` is replaced. Advisory
 * only: nothing fiscal reads it. Browser only — call it from an effect/handler.
 */
export function getDeviceId(): string {
  try {
    const stored = window.localStorage.getItem(DEVICE_ID_KEY);
    if (stored !== null && DEVICE_ID_PATTERN.test(stored)) return stored;
    const fresh = memoryId ?? generateDeviceId();
    window.localStorage.setItem(DEVICE_ID_KEY, fresh);
    memoryId = fresh;
    return fresh;
  } catch {
    memoryId ??= generateDeviceId();
    return memoryId;
  }
}
