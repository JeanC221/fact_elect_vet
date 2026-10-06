import type { DianDocLine } from "@/mappers/dianStatusPanel";

/** Task 11.13 — one section of documents of the «Estado DIAN» panel (rejected or waiting), with the rejection detail. */

export const box = "flex flex-col gap-0.5 rounded-md border p-2";
// Full literals: Tailwind only ships classes it can read in the source.
export const TONE = {
  rejected: { title: "text-status-rejected-text", row: "border-status-rejected-border bg-status-rejected-bg" },
  draft: { title: "text-status-draft-text", row: "border-status-draft-border bg-status-draft-bg" },
} as const;

export function DianDocList({ title, rows, tone }: { title: string; rows: DianDocLine[]; tone: "rejected" | "draft" }) {
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className={`text-xs font-semibold ${TONE[tone].title}`}>{title} ({rows.length})</h3>
      {rows.map((r) => (
        <div key={r.id} className={`${box} ${TONE[tone].row}`}>
          <span className="text-xs font-semibold text-slate-text">{r.label}</span>
          <span className="text-2xs text-muted">{[r.age, r.checked].filter(Boolean).join(" · ")}</span>
          {r.errors && (
            <details className="text-2xs text-slate-text">
              <summary className="cursor-pointer">Detalle del rechazo</summary>
              <p className="whitespace-pre-wrap break-words">{r.errors}</p>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}
