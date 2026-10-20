import type { ReactNode } from "react";

export type BadgeTone = "ok" | "warn" | "err" | "info" | "neutral";

const TONE: Record<BadgeTone, string> = {
  ok: "border-status-accepted-border bg-status-accepted-bg text-status-accepted-text",
  warn: "border-status-draft-border bg-status-draft-bg text-status-draft-text",
  err: "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text",
  info: "border-info-border bg-info-bg text-info-text",
  neutral: "border-grid-line bg-cool-grey text-muted",
};

/** Clases de una insignia (22 px, 12 px de texto, radio 6). */
export function badgeClasses(tone: BadgeTone): string {
  return `inline-flex min-h-[22px] items-center gap-1 rounded-md border px-2 py-0.5 text-xs leading-4 font-semibold ${TONE[tone]}`;
}

/** Insignia: el estado siempre va con ícono + texto (nunca solo color). `icon` debe llevar `aria-hidden`. */
export function Badge({ tone, icon, title, children }: { tone: BadgeTone; icon?: ReactNode; title?: string; children: ReactNode }) {
  return (
    <span className={badgeClasses(tone)} title={title}>
      {icon}
      {children}
    </span>
  );
}
