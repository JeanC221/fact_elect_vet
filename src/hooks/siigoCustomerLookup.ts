import type { SiigoCustomerState } from "@/mappers/siigoCustomerNotice";

/** What Siigo confirmed per document, kept for the life of the drawer. */
export type SiigoCustomerCache = Map<string, SiigoCustomerState>;
export type SiigoCustomerRequest = (identification: string, isNit: boolean) => Promise<{ ok: boolean; data: unknown }>;

export const customerKey = (identification: string, isNit: boolean) => `${isNit ? "N" : "D"}:${identification.trim()}`;

/** A Siigo answer tagged with the document it was read for (`customerKey`; `null` = no document was asked about). */
export interface HeldCustomer { key: string | null; value: SiigoCustomerState }

/**
 * Plan CE · CE5 — the state the drawer may use NOW. An answer held for another document (✎ just changed it, the effect
 * has not run yet) is never shown nor used: a stale `found` must not enable the «solo documento» body for a different
 * document. No document ⇒ `idle`; a document with no answer for it yet ⇒ `loading`.
 */
export function settledCustomerState(held: HeldCustomer, key: string | null): SiigoCustomerState {
  if (held.key === key) return held.value;
  return key === null ? { status: "idle" } : { status: "loading" };
}

const parseRead = (data: unknown): SiigoCustomerState | null => {
  const d = data as { status?: unknown; name?: unknown; emails?: unknown } | null;
  if (d?.status === "not_found") return { status: "not_found" };
  if (d?.status === "found" && typeof d.name === "string" && Array.isArray(d.emails) && d.emails.every((e) => typeof e === "string")) {
    return { status: "found", name: d.name, emails: d.emails as string[] };
  }
  return null;
};

/** CF4 — «Reintentar»: forget one document so the next read asks Siigo again. Other documents stay cached. */
export function forgetCustomer(cache: SiigoCustomerCache, identification: string, isNit: boolean): void {
  cache.delete(customerKey(identification, isNit));
}

/**
 * One read of «does this document exist in Siigo?». Only a confirmed answer (`found` / `not_found`) is cached.
 * A failed or unreadable answer is `unavailable` («sin confirmar») and never invents another state.
 */
export async function readSiigoCustomer(identification: string, isNit: boolean, cache: SiigoCustomerCache, request: SiigoCustomerRequest): Promise<SiigoCustomerState> {
  const key = customerKey(identification, isNit);
  const known = cache.get(key);
  if (known) return known;
  try {
    const { ok, data } = await request(identification.trim(), isNit);
    const read = ok ? parseRead(data) : null;
    if (read) {
      cache.set(key, read);
      return read;
    }
    if (!ok && (data as { error?: { code?: unknown } } | null)?.error?.code === "invalid_document") return { status: "idle" }; // Half-typed document.
  } catch {
    /* offline: «sin confirmar» */
  }
  return { status: "unavailable" };
}
