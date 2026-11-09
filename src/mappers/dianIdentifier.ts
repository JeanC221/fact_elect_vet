/**
 * The DIAN identifier rule, with no dependency but types: shared by the refresh
 * decision (`dianStatus.ts`, task 11.4) and by what a POST answer may record
 * (`schemas/siigo.ts`, `mappers/creditNote.ts`), which cannot import
 * `dianStatus.ts` without an import cycle through `invoiceHistory.ts`.
 */
export type DianDocumentKind = "invoice" | "credit_note" | "partial_credit_note";

/** The raw `stamp` of one Siigo answer. */
export type DianStampRead =
  | "absent"
  | { statusRaw: string | null; cufe: string | null; cude: string | null };

/** Invoice → CUFE only; credit note → CUDE, or CUFE if Siigo names it so. Blank = none. */
export function dianIdentifier(kind: DianDocumentKind, s: { cufe: string | null; cude: string | null }): string | null {
  const candidates = kind === "invoice" ? [s.cufe] : [s.cude, s.cufe];
  for (const c of candidates) if (typeof c === "string" && c.trim() !== "") return c.trim();
  return null;
}

/** A parsed `stamp` block (strings, null or absent) as the rule reads it. */
export function stampReadOf(
  stamp: { status?: string | null; cufe?: string | null; cude?: string | null } | null | undefined,
): DianStampRead {
  if (stamp == null) return "absent";
  return { statusRaw: stamp.status ?? null, cufe: stamp.cufe ?? null, cude: stamp.cude ?? null };
}

/**
 * Audit 2026-11-04 (F-13) — what the FIRST record of a document may say, from
 * the answer to its POST: the refresher's rule (`decideDianTransition` from
 * `Draft`, contract-tested). `Accepted` only WITH its DIAN identifier;
 * `Rejected` as such; anything else — no stamp, `Draft`, an unknown status, an
 * `Accepted` without identifier — is `Draft`, which the DIAN pass re-reads for
 * a stamped document. Never `Accepted` with an empty identifier: once
 * `Accepted`, nothing re-reads it (`.claude/CLAUDE.md` «Tolerance contract»).
 */
export function initialDianRecord(
  kind: DianDocumentKind,
  stamp: DianStampRead,
): { status: "Accepted" | "Rejected" | "Draft"; identifier: string } {
  if (stamp === "absent") return { status: "Draft", identifier: "" };
  if (stamp.statusRaw === "Rejected") return { status: "Rejected", identifier: "" };
  if (stamp.statusRaw === "Accepted") {
    const identifier = dianIdentifier(kind, stamp);
    if (identifier !== null) return { status: "Accepted", identifier };
  }
  return { status: "Draft", identifier: "" };
}
