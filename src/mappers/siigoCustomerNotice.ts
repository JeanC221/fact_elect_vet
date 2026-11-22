import { z } from "zod";

/**
 * Plan V · V4.3 (`docs/PLAN_VENTAS_MOSTRADOR.md` P4, H-10) — pure half of the drawer's notice «este tercero ya
 * existe en Siigo con otros datos». Siigo ignores the `customer` block of the body for a third party it already
 * holds (`EVIDENCIA_APIS.md §1.14`), so what the person types in the drawer for name or email never reaches it.
 * This only makes that visible; nothing is written to Siigo or Provet.
 *
 * Only name and email are compared: Siigo's `id_type` value was measured by key, not by value (§1.14, PV-1), and
 * its address/city objects came back without keys — comparing them would invent differences.
 */
export class SiigoCustomerUnreadableError extends Error {
  constructor(reason: string) {
    super(`El tercero de Siigo no se pudo leer: ${reason}.`);
    this.name = "SiigoCustomerUnreadableError";
  }
}

/** Tolerant on purpose (`.passthrough()`); the logic below still throws when the name is absent. */
const customerSchema = z
  .object({
    name: z.union([z.string(), z.array(z.string())]).optional(),
    contacts: z.array(z.object({ email: z.string().optional() }).passthrough()).optional(),
  })
  .passthrough();
const listingSchema = z.object({ results: z.array(customerSchema) }).passthrough();

export type SiigoCustomerRead = { kind: "none" } | { kind: "one"; name: string; emails: string[] };

/** `GET /v1/customers?identification=…` body → what the notice compares. 2+ matches or an unreadable one throw: never «none». */
export function parseSiigoCustomerListing(body: unknown): SiigoCustomerRead {
  const parsed = listingSchema.safeParse(body);
  if (!parsed.success) throw new SiigoCustomerUnreadableError("sin lista de resultados");
  const { results } = parsed.data;
  if (results.length === 0) return { kind: "none" };
  if (results.length > 1) throw new SiigoCustomerUnreadableError("hay más de un tercero con ese documento");
  const raw = results[0].name;
  const name = (Array.isArray(raw) ? raw.map((p) => p.trim()).filter(Boolean).join(" ") : (raw ?? "").trim());
  if (!name) throw new SiigoCustomerUnreadableError("sin nombre");
  const emails = (results[0].contacts ?? []).map((c) => (c.email ?? "").trim().toLowerCase()).filter(Boolean);
  return { kind: "one", name, emails };
}

export interface TypedCustomer {
  name: string;
  email: string;
}
export interface CustomerDifference {
  field: "name" | "email";
  typed: string;
  siigo: string | null;
}

/** Words of a name: no accents or case; dots and apostrophes vanish («S.A.S.» = «SAS»); commas, hyphens and the like split. */
const nameWords = (raw: string): string[] =>
  raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** A word of the shorter name is in the longer one as is, or — an initial («D.») — as the start of one of its words. */
const found = (w: string, longer: string[]): boolean => longer.includes(w) || (w.length === 1 && longer.some((l) => l.startsWith(w)));

/**
 * Same person's name however it is cased, accented, punctuated or ordered («PEREZ ana maría» = «Ana María Pérez»), or
 * when one side lacks a middle name or abbreviates it («SARA MEDINA CORDERO» = «Medina Cordero Sara Daniela»,
 * «Sara D. Medina» = «Sara Daniela Medina»): every word of one name (at least two) is in the other.
 * This only feeds an informative notice; it never blocks an emission.
 */
const sameName = (a: string, b: string): boolean => {
  const [x, y] = [nameWords(a), nameWords(b)];
  if ([...x].sort().join(" ") === [...y].sort().join(" ")) return true;
  const within = (small: string[], big: string[]) => small.length >= 2 && small.every((w) => found(w, big));
  return within(x, y) || within(y, x);
};

export function customerDifferences(typed: TypedCustomer, siigo: Extract<SiigoCustomerRead, { kind: "one" }>): CustomerDifference[] {
  const out: CustomerDifference[] = [];
  const name = typed.name.trim();
  if (name && !sameName(name, siigo.name)) out.push({ field: "name", typed: name, siigo: siigo.name });
  const email = typed.email.trim();
  if (email && !siigo.emails.includes(email.toLowerCase())) out.push({ field: "email", typed: email, siigo: siigo.emails[0] ?? null });
  return out;
}

export type SiigoCustomerState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "not_found" }
  | { status: "unavailable" }
  | { status: "found"; name: string; emails: string[] };

export interface CustomerNoticeView {
  tone: "warn" | "muted";
  title: string;
  lines: string[];
  footer?: string;
}

const FIELD_LABEL = { name: "Nombre", email: "Correo" } as const;

/** What the drawer shows, or `null` for nothing. A not-found third party needs no notice: Siigo creates it from the body. */
export function customerNoticeView(state: SiigoCustomerState, typed: TypedCustomer): CustomerNoticeView | null {
  if (state.status === "unavailable") {
    return { tone: "muted", title: "Tercero en Siigo sin confirmar", lines: ["No se pudo consultar si este documento ya existe en Siigo."] };
  }
  if (state.status !== "found") return null;
  const diffs = customerDifferences(typed, { kind: "one", name: state.name, emails: state.emails });
  if (diffs.length === 0) return null;
  return {
    tone: "warn",
    title: "Este documento ya existe en Siigo con otros datos",
    lines: diffs.map((d) => `${FIELD_LABEL[d.field]}: aquí «${d.typed}»; en Siigo ${d.siigo === null ? "sin correo" : `«${d.siigo}»`}.`),
    footer: "Siigo conserva sus datos: el tercero no se actualiza con lo escrito aquí. La factura sale a nombre del tercero de Siigo.",
  };
}
