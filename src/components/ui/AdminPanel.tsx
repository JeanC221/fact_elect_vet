import type { ReactNode } from "react";
import Link from "next/link";
import { Lock, OctagonX } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { buttonClasses } from "@/components/ui/Button";
import { SESSION_CLOSED_TEXT, SESSION_CLOSED_TITLE } from "@/mappers/uxPulido";

/**
 * T14 14.18 — piezas comunes de los paneles de administración de Ajustes (AD-01…AD-11): la tarjeta de 760 px con
 * «Para qué sirve», los subtítulos de grupo, cada registro con su borde de severidad y el mensaje textual de
 * Siigo/DIAN en recuadro. Solo presentación: ninguna decide nada.
 */

/** Ancho de los paneles de administración (hoy 448 px lo trunca todo a 10 px). */
export const ADMIN_COLUMN = "w-full max-w-[760px]";
/** Auditoría es la única tabla: usa 1040 px (AD-10). */
export const ADMIN_COLUMN_WIDE = "w-full max-w-[1040px]";

interface PanelCardProps {
  title: string;
  /** U-03: la página ya tiene un h1 igual; el título queda solo para lectores de pantalla. */
  hideTitle?: boolean;
  /** Insignia junto al título (p. ej. «2 bloqueadas»). */
  badge?: ReactNode;
  /** Texto gris a la derecha del título (p. ej. «Consultado a las 10:41»). */
  meta?: ReactNode;
  /** Botones del encabezado («Actualizar», «Buscar»…). */
  actions?: ReactNode;
  /** 1040 px en vez de 760 (solo la tabla de Auditoría). */
  wide?: boolean;
  children: ReactNode;
}

export function PanelCard({ title, hideTitle = false, badge, meta, actions, wide = false, children }: PanelCardProps) {
  return (
    <section className={`${wide ? ADMIN_COLUMN_WIDE : ADMIN_COLUMN} rounded-md border border-grid-line bg-pure-white`}>
      <div className="flex flex-wrap items-center gap-2.5 border-b border-grid-line px-3.5 py-2.5">
        <h2 className={hideTitle ? "sr-only" : "text-[15px] font-semibold text-slate-text"}>{title}</h2>
        {badge}
        <span className="flex-1" />
        {meta && <span className="text-xs text-muted">{meta}</span>}
        {actions}
      </div>
      <div className="flex flex-col gap-2.5 px-3.5 py-3 text-[13px] text-slate-text">{children}</div>
    </section>
  );
}

/** «Para qué sirve: …» — una línea que dice qué es el panel y qué hacer con él. */
export function PanelPurpose({ children }: { children: ReactNode }) {
  return (
    <p className="text-[13px] text-muted">
      <b className="font-semibold text-slate-text">Para qué sirve:</b> {children}
    </p>
  );
}

const SUB_TONE = { err: "text-status-rejected-text", warn: "text-status-draft-text", neutral: "text-muted", plain: "text-slate-text" } as const;

/** Subtítulo de grupo (ícono + título + conteo), con el color de su severidad. */
export function PanelSub({ tone = "plain", icon, children }: { tone?: keyof typeof SUB_TONE; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className={`mt-1 flex items-center gap-1.5 text-[13px] font-semibold ${SUB_TONE[tone]}`}>
      {icon}
      {children}
    </div>
  );
}

const ITEM_TONE = { err: "border-status-rejected-border", warn: "border-status-draft-border", neutral: "border-grid-line" } as const;

export function PanelList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul className="flex flex-col gap-2" aria-label={label}>
      {children}
    </ul>
  );
}

/** Un registro de la lista: borde rojo si exige acción, ámbar si espera, gris si solo informa. */
export function PanelItem({ tone = "neutral", children }: { tone?: keyof typeof ITEM_TONE; children: ReactNode }) {
  return <li className={`flex flex-col gap-1.5 rounded-md border px-3 py-2.5 text-[13px] ${ITEM_TONE[tone]}`}>{children}</li>;
}

/** Línea de encabezado de un registro: quién (negrita) · detalle · a la derecha, la insignia o la edad. */
export function PanelItemHead({ who, detail, end }: { who: ReactNode; detail?: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-semibold text-slate-text">{who}</span>
      {detail && <span className="text-muted">{detail}</span>}
      <span className="flex-1" />
      {end}
    </div>
  );
}

export function PanelMeta({ children }: { children: ReactNode }) {
  return <div className="text-xs text-muted">{children}</div>;
}

/** Texto que escribió Siigo o la DIAN: se muestra tal cual, envuelto, nunca reescrito. */
export function RawMessage({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-md border border-grid-line bg-slate-50 px-2 py-1.5 text-xs">
      <span className="mb-0.5 block font-semibold text-muted">{label}</span>
      <code className="whitespace-pre-wrap break-words font-mono text-slate-text">{children}</code>
    </div>
  );
}

/** «Qué hacer: …» bajo un registro que exige acción. */
export function WhatToDo({ children }: { children: ReactNode }) {
  return (
    <div className="text-xs text-muted">
      <b className="font-semibold text-slate-text">Qué hacer:</b> {children}
    </div>
  );
}

/**
 * Sesión vencida en un panel (AD-02/AD-05): el 401 ya no se confunde con «no se pudo leer». Compartido por los
 * paneles de Ajustes; lleva a /login (nada se perdió: son lecturas).
 */
export function SessionExpiredAlert({ children }: { children?: ReactNode }) {
  return (
    <Alert
      tone="warn"
      icon={<Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      title={SESSION_CLOSED_TITLE}
      actions={
        <Link href="/login" className={buttonClasses({ variant: "primary", size: "sm" })}>
          Iniciar sesión
        </Link>
      }
    >
      {children ?? `${SESSION_CLOSED_TEXT} No se perdió nada.`}
    </Alert>
  );
}

/** Una lista que no se pudo leer: 401 → volver a entrar; 403 → solo administración; el resto → mensaje propio del panel. */
export type PanelFailure = { kind: "session" } | { kind: "forbidden" } | { kind: "error"; title: string; text: string };

/** Clasifica un estado HTTP; `error` solo se usa cuando no es 401 ni 403. */
export function panelFailure(status: number | null, error: { title: string; text: string }): PanelFailure {
  if (status === 401) return { kind: "session" };
  if (status === 403) return { kind: "forbidden" };
  return { kind: "error", ...error };
}

export function PanelFailureAlert({ failure, sessionText, forbiddenText }: { failure: PanelFailure; sessionText: string; forbiddenText: string }) {
  if (failure.kind === "session") return <SessionExpiredAlert>{sessionText}</SessionExpiredAlert>;
  if (failure.kind === "forbidden") {
    return (
      <Alert tone="info" icon={<Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Esta sección es solo para administración">
        {forbiddenText}
      </Alert>
    );
  }
  return (
    <Alert tone="err" icon={<OctagonX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title={failure.title}>
      {failure.text}
    </Alert>
  );
}
