"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiRequest } from "@/services/apiClient";
import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";
import { customerKey, forgetCustomer, readSiigoCustomer, settledCustomerState, type HeldCustomer, type SiigoCustomerCache } from "./siigoCustomerLookup";

/** Typing pause before asking Siigo: one read per document the person settles on, not one per keystroke. */
export const CUSTOMER_LOOKUP_DEBOUNCE_MS = 700;

const request = (identification: string, isNit: boolean) => apiRequest("/api/siigo-customer", { method: "POST", body: { identification, isNit }, cache: "no-store" });

/**
 * Plan V · V4.3 / Plan CF · CF4 — the drawer's read of «does this document already exist in Siigo?» (`POST /api/siigo-customer`).
 * Refresh contract: asked when the drawer opens, when the document or its type changes (debounced) and on `retry()`
 * (no debounce); what Siigo confirmed for a document is kept for the life of the drawer, so editing the name never re-asks.
 * A failed read is `unavailable` («sin confirmar»); it never invents a value.
 */
export function useSiigoCustomer(identification: string, isNit: boolean, enabled: boolean): { state: SiigoCustomerState; retry: () => void } {
  // CF7: a document to ask about starts as «loading», so `idle` with a document means Siigo refused it (`invalid_document`).
  // CE5: every answer is held with the document it belongs to, so a render between a document change and the effect never shows (or enables the variant with) the old one.
  const key = enabled && identification.trim() ? customerKey(identification, isNit) : null;
  const [held, setHeld] = useState<HeldCustomer>(() => ({ key, value: key ? { status: "loading" } : { status: "idle" } }));
  const state = settledCustomerState(held, key);
  const [retries, setRetries] = useState(0);
  const cache = useRef<SiigoCustomerCache>(new Map());
  const handled = useRef(0);

  useEffect(() => {
    const doc = identification.trim();
    if (!enabled || !doc) {
      setHeld({ key: null, value: { status: "idle" } });
      return;
    }
    const docKey = customerKey(doc, isNit);
    const immediate = retries !== handled.current;
    handled.current = retries;
    const known = cache.current.get(customerKey(doc, isNit));
    if (known) {
      setHeld({ key: docKey, value: known });
      return;
    }
    let cancelled = false;
    setHeld({ key: docKey, value: { status: "loading" } });
    const timer = setTimeout(async () => {
      const next = await readSiigoCustomer(doc, isNit, cache.current, request);
      if (!cancelled) setHeld({ key: docKey, value: next });
    }, immediate ? 0 : CUSTOMER_LOOKUP_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [identification, isNit, enabled, retries]);

  const retry = useCallback(() => {
    forgetCustomer(cache.current, identification, isNit);
    setRetries((n) => n + 1);
  }, [identification, isNit]);

  return { state, retry };
}
