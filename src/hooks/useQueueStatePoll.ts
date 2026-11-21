"use client";

import { useEffect, useRef } from "react";
import { apiRequest } from "@/services/apiClient";
import { getTabId } from "./deviceIdStorage";
import type { QueueStateWire } from "@/mappers/queueStateWire";
import { needsFullRefresh, QUEUE_DISMISSAL_EVENT } from "@/mappers/queueDismissClient";
import { OPEN_ROW_POLL_MS, PAGE_POLL_MS, parseQueueStateResponse, pollIds, queueStatePollUrl } from "@/mappers/queueStatePoll";

/** The verified states of `ids`, or null when the read failed, was `unavailable` or classified nothing. */
async function readStates(ids: readonly string[]): Promise<ReadonlyMap<string, QueueStateWire> | null> {
  try {
    const { ok, data } = await apiRequest(queueStatePollUrl(ids), { cache: "no-store", headers: { "X-Device-Id": getTabId() } });
    const update = ok ? parseQueueStateResponse(data) : null;
    return update && update.status === "ok" && update.states.size > 0 ? update.states : null;
  } catch {
    return null; // Offline: the Provet poll reports it; the next tick tries again.
  }
}

interface UseQueueStatePollOptions {
  /** The row whose panel is open (polled every 5 s), or null. */
  openId: string | null;
  /** The rows the page lists (polled every 10 s); only while `pageEnabled`. */
  pageIds: readonly string[];
  /** The queue tab is the one on screen. The open row is polled regardless. */
  pageEnabled: boolean;
  onStates: (states: ReadonlyMap<string, QueueStateWire>) => void;
  /** Full Provet poll now: used when the light read could not give the state of a row just saved (`needsFullRefresh`). */
  onFullRefresh?: () => void;
}

/**
 * M.6b (`docs/AUDIT_REPORT.md` §16.3-C) — light poll of `GET /api/queue-state`: the billing state of the open row
 * every 5 s and of the listed rows every 10 s, so a desk sees «Emitiendo · Andrea» seconds after another one pressed
 * the button instead of at the next 20 s Provet poll. No Provet, no Siigo, one indexed SELECT on the server.
 *
 * Paused while the tab is hidden; resumes with an immediate read. A failed or `unavailable` read changes nothing:
 * the Provet poll owns the error banner and the «Sin verificar» state. One request per kind at a time, so a slow
 * database never stacks a second one on top.
 */
export function useQueueStatePoll({ openId, pageIds, pageEnabled, onStates, onFullRefresh }: UseQueueStatePollOptions): void {
  const latest = useRef({ openId, pageIds, pageEnabled, onStates, onFullRefresh });
  useEffect(() => {
    latest.current = { openId, pageIds, pageEnabled, onStates, onFullRefresh };
  }, [openId, pageIds, pageEnabled, onStates, onFullRefresh]);
  const busy = useRef({ open: false, page: false });

  useEffect(() => {
    let cancelled = false;
    const run = async (kind: "open" | "page"): Promise<void> => {
      if (document.visibilityState !== "visible" || busy.current[kind]) return;
      const { openId: open, pageIds: page, pageEnabled: pageOn, onStates: apply } = latest.current;
      const ids = kind === "open" ? (open ? [open] : []) : pageOn ? pollIds(open, page) : [];
      if (ids.length === 0) return;
      busy.current[kind] = true;
      try {
        const states = await readStates(ids);
        if (!cancelled && states) apply(states);
      } finally {
        busy.current[kind] = false;
      }
    };
    const both = () => {
      void run("open");
      void run("page");
    };
    const openTimer = setInterval(() => void run("open"), OPEN_ROW_POLL_MS);
    const pageTimer = setInterval(() => void run("page"), PAGE_POLL_MS);
    document.addEventListener("visibilitychange", both);
    return () => {
      cancelled = true;
      clearInterval(openTimer);
      clearInterval(pageTimer);
      document.removeEventListener("visibilitychange", both);
    };
  }, []);

  // V3.4: after «Ya está en Siigo» / «Volver a la lista» saved, read that row's server state now (the other desks get it from the 10 s poll).
  useEffect(() => {
    const onChanged = (e: Event) => {
      const id = (e as CustomEvent<{ id?: unknown }>).detail?.id;
      if (typeof id !== "string") return;
      void readStates([id]).then((states) => {
        if (states) latest.current.onStates(states);
        if (needsFullRefresh(id, states)) latest.current.onFullRefresh?.();
      });
    };
    window.addEventListener(QUEUE_DISMISSAL_EVENT, onChanged);
    return () => window.removeEventListener(QUEUE_DISMISSAL_EVENT, onChanged);
  }, []);

  // Opening a panel reads its row now, not at the next tick.
  useEffect(() => {
    if (openId && document.visibilityState === "visible" && !busy.current.open) {
      busy.current.open = true;
      void readStates([openId])
        .then((states) => {
          if (states) latest.current.onStates(states);
        })
        .finally(() => {
          busy.current.open = false;
        });
    }
  }, [openId]);
}
