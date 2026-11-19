import { z } from "zod";

/**
 * PC8 (H-3c) — which PC acted, for the fiscal audit events. `X-Puesto` is the first 8
 * characters of the browser's persistent device id: it names the workstation, never the
 * person, and it is not an IP. Advisory: a missing or malformed header only means the
 * event is written without `detail.puesto` — the audit never blocks anything.
 */
export const PUESTO_PATTERN = /^[0-9a-f]{8}$/;

/** Fiscal events that record the workstation (emission, partial credit note, annulment, edit lock takeover). */
const PUESTO_EVENTS: ReadonlySet<string> = new Set([
  "invoice.emit", "partial_credit_note.emit", "annulment.emit", "queue.edit_takeover",
]);

/** Client side: the 8-char workstation label of a device id (`""` if it is not one). */
export function puestoFromDeviceId(deviceId: string): string {
  const puesto = deviceId.slice(0, 8);
  return PUESTO_PATTERN.test(puesto) ? puesto : "";
}

/** The extra `detail` key allowed for `event` (none for non-fiscal events). */
export function puestoShape(event: string): Record<string, z.ZodType> {
  return PUESTO_EVENTS.has(event) ? { puesto: z.string().regex(PUESTO_PATTERN) } : {};
}

/** The described event with `detail.puesto` added when the event is fiscal and the header valid; otherwise the very same object. */
export function withPuesto<E extends { event: string; detail?: Record<string, unknown> | null }>(described: E, header: string | null): E {
  if (header === null || !PUESTO_EVENTS.has(described.event) || !PUESTO_PATTERN.test(header)) return described;
  return { ...described, detail: { ...(described.detail ?? {}), puesto: header } };
}
