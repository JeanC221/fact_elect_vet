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

/** Edit distance (insert, delete, replace). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/**
 * Two words of a name that are the same, typos allowed: equal; an initial («D.») and the start of a word; or, with the
 * same document already matching, one slip of the keyboard (4+ letters) or two (5+ letters). 3 letters or fewer: exact.
 */
const sameWord = (a: string, b: string): boolean => {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === 1) return long.startsWith(short);
  if (short.length < 4) return false;
  return editDistance(a, b) <= (long.length >= 5 ? 2 : 1);
};

/** Every word of `small` (at least two of them) matches a different word of `big`. */
const within = (small: string[], big: string[]): boolean => {
  const free = [...big];
  return small.length >= 2 && small.every((w) => {
    const i = free.findIndex((o) => sameWord(w, o));
    if (i >= 0) free.splice(i, 1);
    return i >= 0;
  });
};

/**
 * Same person's name however it is cased, accented, punctuated or ordered («PEREZ ana maría» = «Ana María Pérez»),
 * when one side lacks a middle name or abbreviates it («SARA MEDINA CORDERO» = «Medina Cordero Sara Daniela»,
 * «Sara D. Medina» = «Sara Daniela Medina»), or with a typo («LISETH» = «LIZETH»): the document already matches, so
 * a name this close is the same third party. Measured 2026-11-22 on 60 real third parties: 12 of 13 «distinct»
 * names were that. This only feeds an informative notice; it never blocks an emission.
 */
const sameName = (a: string, b: string): boolean => {
  const [x, y] = [nameWords(a), nameWords(b)];
  if ([...x].sort().join(" ") === [...y].sort().join(" ")) return true;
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
