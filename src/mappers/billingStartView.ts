import { z } from "zod";

/**
 * F.4 (§19.2-A) — what the «Inicio de la app» card in Ajustes shows and sends. Pure: the component renders
 * and calls the API, nothing here decides what is billable (that is the server's rule, F.1–F.3).
 *
 * Colombia has no daylight saving time, so the clinic's wall clock is always UTC-5.
 */

const COT_OFFSET_MS = 5 * 60 * 60 * 1000;

/** `GET`/`PUT /api/settings/billing-start` (the PUT adds `previousBillingStartAt`, unused here). */
const billingStartSchema = z.object({
  billingStartAt: z.string().datetime({ offset: true }).nullable(),
  updatedAt: z.string().datetime({ offset: true }),
  updatedByName: z.string().nullable(),
});
export type BillingStartView = z.infer<typeof billingStartSchema>;

/** `null` = the body is not what the route promises: the card says so instead of showing «sin fecha». */
export function parseBillingStartResponse(data: unknown): BillingStartView | null {
  const parsed = billingStartSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** The clinic's wall-clock fields (Colombia) of an instant. */
function cotParts(ms: number): { y: number; mo: number; d: number; h: number; mi: number } {
  const t = new Date(ms - COT_OFFSET_MS);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes() };
}

const two = (n: number): string => String(n).padStart(2, "0");

/** «21/10/2026 6:00 a. m.» in Colombia time; `null` for an unreadable instant. */
export function formatBillingStart(iso: string | null | undefined): string | null {
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return null;
  const p = cotParts(ms);
  const hour12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${two(p.d)}/${two(p.mo)}/${p.y} ${hour12}:${two(p.mi)} ${p.h < 12 ? "a. m." : "p. m."}`;
}

/** Value for `<input type="datetime-local">` («2026-10-21T06:00», Colombia time); `""` for none/unreadable. */
export function toInputValue(iso: string | null | undefined): string {
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return "";
  const p = cotParts(ms);
  return `${p.y}-${two(p.mo)}-${two(p.d)}T${two(p.h)}:${two(p.mi)}`;
}

/** «Usar la hora actual»: now, to the minute (the input has no seconds), in Colombia time. */
export function nowInputValue(now: Date): string {
  return toInputValue(new Date(Math.floor(now.getTime() / 60_000) * 60_000).toISOString());
}

const INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * The `datetime-local` value read as Colombia time → ISO with an explicit `-05:00` (the API refuses a naive
 * time: the server would read it as UTC, five hours off). `null` for empty or impossible values (31/02, 25:00).
 */
export function inputToIso(value: string): string | null {
  const m = INPUT_PATTERN.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi)) + COT_OFFSET_MS;
  // Date.UTC rolls 31/02 over to March: only a value that reads back the same is a real date.
  return toInputValue(new Date(ms).toISOString()) === value.trim() ? `${y}-${mo}-${d}T${h}:${mi}:00-05:00` : null;
}

/** Which of the card's three situations applies. Unknown mode counts as Producción: the alert is the safe side. */
export type BillingStartSituation = "set" | "missing_production" | "missing_test";

export function billingStartSituation(mode: "production" | "sandbox" | null, billingStartAt: string | null): BillingStartSituation {
  if (billingStartAt !== null) return "set";
  return mode === "sandbox" ? "missing_test" : "missing_production";
}

/** How a failed `PUT` is told to the admin. The server's own message is used as written. */
export type SaveFailure =
  | { kind: "field"; message: string }
  | { kind: "conflict"; message: string; current: string | null }
  | { kind: "not_saved"; message: string }
  | { kind: "uncertain"; message: string }
  | { kind: "session" }
  | { kind: "forbidden" };

const UNCERTAIN = "Puede que la fecha sí haya quedado guardada. Pulse «Actualizar» y compruebe el valor antes de intentar de nuevo.";

/**
 * 400 → the field; 409 → someone else saved (nothing written); 503 → nothing written;
 * anything else (500, a lost response, a body that is not JSON) → possibly written: never «no se guardó».
 * `status === null` = the request itself failed (network).
 */
export function billingStartSaveFailure(status: number | null, body: unknown): SaveFailure {
  if (status === 401) return { kind: "session" };
  if (status === 403) return { kind: "forbidden" };
  const error = (body as { error?: { message?: unknown } } | null)?.error;
  const serverMessage = typeof error?.message === "string" && error.message.trim() ? error.message : null;
  if (status === 400) return { kind: "field", message: serverMessage ?? "La fecha no es válida." };
  if (status === 409) {
    const current = (body as { current?: unknown } | null)?.current;
    return {
      kind: "conflict",
      message: serverMessage ?? "Otro administrador cambió la fecha mientras la editaba.",
      current: typeof current === "string" ? current : null,
    };
  }
  if (status === 503) return { kind: "not_saved", message: serverMessage ?? "No se guardó nada. Reintente." };
  return { kind: "uncertain", message: UNCERTAIN };
}
