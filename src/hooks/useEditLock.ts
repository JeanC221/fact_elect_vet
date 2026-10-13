"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/apiClient";
import { getDeviceId } from "./deviceIdStorage";
import { EditLockController, INITIAL_SNAPSHOT, type EditLockDeps, type EditLockSnapshot } from "./editLockController";

const BROWSER_DEPS: EditLockDeps = {
  deviceId: getDeviceId,
  request: (path, init) => apiRequest(path, init).then(({ ok, data }) => ({ ok, data })),
  beacon: (url) => typeof navigator.sendBeacon === "function" && navigator.sendBeacon(url),
  isVisible: () => document.visibilityState === "visible",
};

export interface UseEditLockResult extends EditLockSnapshot {
  takeover: () => void;
  dismissNotice: () => void;
}

/**
 * Task 5.8 — takes the soft edit lock while the quick-edit drawer is open on
 * `consultationId` (`null` = closed), renews it every 30 s while the tab is
 * visible, and releases it on close or `pagehide`. Advisory: the returned
 * status only drives a notice and never disables the emit button.
 */
export function useEditLock(consultationId: string | null): UseEditLockResult {
  const [snapshot, setSnapshot] = useState<EditLockSnapshot>(INITIAL_SNAPSHOT);
  const controller = useRef<EditLockController | null>(null);
  if (controller.current === null) controller.current = new EditLockController(BROWSER_DEPS, setSnapshot);

  useEffect(() => {
    const c = controller.current!;
    const onPageHide = () => c.pageHide();
    const onVisibility = () => c.visibilityChanged();
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      c.close();
    };
  }, []);

  useEffect(() => {
    const c = controller.current!;
    if (consultationId === null) c.close();
    else c.open(consultationId);
  }, [consultationId]);

  const takeover = useCallback(() => controller.current?.takeover(), []);
  const dismissNotice = useCallback(() => controller.current?.dismissNotice(), []);
  return { ...snapshot, takeover, dismissNotice };
}
