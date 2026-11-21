"use client";

import { useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/apiClient";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";

/** Typing pause before asking Siigo: one read per document the person settles on, not one per keystroke. */
export const CUSTOMER_LOOKUP_DEBOUNCE_MS = 700;

const FOUND = (data: unknown): SiigoCustomerState | null => {
  const d = data as { status?: unknown; name?: unknown; emails?: unknown } | null;
  if (d?.status === "not_found") return { status: "not_found" };
  if (d?.status === "found" && typeof d.name === "string" && Array.isArray(d.emails) && d.emails.every((e) => typeof e === "string")) {
    return { status: "found", name: d.name, emails: d.emails as string[] };
  }
  return null;
};

/**
 * Plan V · V4.3 — the drawer's read of «does this document already exist in Siigo?» (`POST /api/siigo-customer`).
 * Refresh contract: asked when the drawer opens and again only when the document or its type changes (debounced);
 * what Siigo confirmed for a document is kept for the life of the drawer, so editing the name never re-asks.
 * A failed read is `unavailable` («sin confirmar») and is retried on the next document change; it never invents a value.
 */
export function useSiigoCustomer(identification: string, isNit: boolean, enabled: boolean): SiigoCustomerState {
  const [state, setState] = useState<SiigoCustomerState>({ status: "idle" });
  const confirmed = useRef(new Map<string, SiigoCustomerState>());

  useEffect(() => {
    const doc = identification.trim();
    if (!enabled || !doc) {
      setState({ status: "idle" });
      return;
    }
    const key = `${isNit ? "N" : "D"}:${doc}`;
    const known = confirmed.current.get(key);
    if (known) {
      setState(known);
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    const timer = setTimeout(async () => {
      let next: SiigoCustomerState = { status: "unavailable" };
      try {
        const { ok, data } = await apiRequest("/api/siigo-customer", { method: "POST", body: { identification: doc, isNit }, cache: "no-store" });
        const read = ok ? FOUND(data) : null;
        if (read) {
          next = read;
          confirmed.current.set(key, read);
        } else if (!ok && (data as { error?: { code?: unknown } } | null)?.error?.code === "invalid_document") {
          next = { status: "idle" }; // Half-typed document: nothing to ask yet.
        }
      } catch {
        /* offline: «sin confirmar» */
      }
      if (!cancelled) setState(next);
    }, CUSTOMER_LOOKUP_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [identification, isNit, enabled]);

  return state;
}
