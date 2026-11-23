"use client";

import { useEffect, useState } from "react";
import { FlaskConical, HelpCircle } from "lucide-react";
import { emissionModeTag, type EmissionModeTag as Tag } from "@/mappers/emissionModeState";
import type { EnvironmentMode } from "@/mappers/credentials";
import { fetchServerMode } from "@/hooks/emissionOptionsStorage";
import { nextServerMode, subscribeEmissionModeSync } from "@/hooks/emissionModeSync";

const ICON = {
  production: null,
  sandbox: FlaskConical,
  unknown: HelpCircle,
} as const;

/** Chip por estado (MD2): Producción blanco y discreto; Pruebas y sin confirmar, sólidos. */
const CHIP: Record<Tag["kind"], string> = {
  production: "border-input-border bg-pure-white text-slate-text",
  sandbox: "border-mode-test bg-mode-test text-pure-white uppercase tracking-wider",
  unknown: "border-danger bg-danger text-pure-white",
};

/** Clase del borde superior de la barra según el modo (la calcula este archivo; `NavBar` solo la aplica). */
export function modeBarClass(tag: Tag | null): string {
  if (!tag) return "";
  return tag.kind === "sandbox" ? "mode-bar-sandbox" : tag.kind === "unknown" ? "mode-bar-unknown" : "";
}

/** Lo que significa cada modo, para el cursor y los lectores de pantalla. */
const MEANING: Record<Tag["kind"], string> = {
  production: "Las facturas se envían a la DIAN y tienen validez legal.",
  sandbox: "Las facturas NO llegan a la DIAN, pero las notas crédito sí. Solo para practicar facturas.",
  unknown: "No se pudo confirmar si la app emite en Pruebas o en Producción.",
};

/**
 * Modo de emisión que informa el SERVIDOR, o `null` mientras la petición no termina
 * (nunca se muestra una suposición). Compartido por la etiqueta y la franja del menú.
 */
export function useEmissionModeTag(): Tag | null {
  // `undefined` = la primera lectura no terminó (no se muestra nada); `null` = el servidor no respondió (sin confirmar).
  const [mode, setMode] = useState<EnvironmentMode | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    const load = async () => {
      const fetched = await fetchServerMode();
      if (active) setMode((previous) => nextServerMode(previous ?? null, fetched));
    };
    void load();
    // Al guardar el modo, al volver a la pestaña y cada minuto: sin F5, y sin tumbar el chip por un corte de red breve.
    const stop = subscribeEmissionModeSync(() => void load());
    return () => { active = false; stop(); };
  }, []);
  return mode === undefined ? null : emissionModeTag(mode);
}

/** Chip de modo: ícono o punto + texto + explicación (Q-10, nunca solo color). `compact`: bajo 1280 px solo el modo; el texto largo queda en el title. `data-mode` lo usan las pruebas y las capturas. */
export function EmissionModeBadge({ tag, compact = false }: { tag: Tag; compact?: boolean }) {
  const Icon = ICON[tag.kind];
  const [name, ...rest] = tag.label.split(" · ");
  const suffix = rest.join(" · ");
  return (
    <span data-mode={tag.kind} title={MEANING[tag.kind]}>
      <span className={`inline-flex h-[26px] items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-bold ${CHIP[tag.kind]}`}>
        {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <span className="h-2 w-2 shrink-0 rounded-full bg-status-accepted-dot" aria-hidden="true" />}
        {tag.kind === "unknown" ? (
          tag.label
        ) : compact ? (
          <>
            <span className="xl:hidden">{name}</span>
            <span className="hidden xl:inline">{name}{suffix && <small className="ml-1 text-[11px] font-medium normal-case tracking-normal"> · {suffix}</small>}</span>
          </>
        ) : (
          <>{name}{suffix && <small className="ml-1 text-[11px] font-medium normal-case tracking-normal"> · {suffix}</small>}</>
        )}
        <span className="sr-only">. {MEANING[tag.kind]}</span>
      </span>
    </span>
  );
}

/** Franja bajo el menú (Q-09): solo en Pruebas o con el modo sin confirmar; en Producción no hay franja. */
export function EmissionModeStrip({ tag }: { tag: Tag | null }) {
  if (!tag || tag.kind === "production") return null;
  const unknown = tag.kind === "unknown";
  return (
    <div
      role="status"
      data-mode-strip={tag.kind}
      className={`flex items-center gap-2 border-b px-4 py-2 text-[13px] ${unknown ? "border-danger bg-status-rejected-bg text-status-rejected-text" : "border-mode-test bg-mode-test-soft text-mode-test-ink"}`}
    >
      <b className={`shrink-0 rounded-md px-2 py-0.5 text-xs uppercase tracking-wider text-pure-white ${unknown ? "bg-danger" : "bg-mode-test"}`}>
        {unknown ? "Emisión bloqueada" : "Pruebas"}
      </b>
      {unknown ? (
        <span className="min-w-0 flex-1"><b>No se pudo confirmar el modo.</b> La emisión queda bloqueada hasta confirmarlo. Recargue la página.</span>
      ) : (
        <span className="min-w-0 flex-1"><b>Modo Pruebas:</b> las facturas no van a la DIAN y no valen. <b>Las notas crédito sí se envían a la DIAN</b> y tienen efecto real: no las practique aquí.</span>
      )}
      {unknown && (
        <button type="button" onClick={() => window.location.reload()} className="ml-auto h-[26px] shrink-0 rounded-md border border-danger bg-pure-white px-2.5 text-xs font-semibold text-danger hover:bg-status-rejected-bg">
          Recargar
        </button>
      )}
    </div>
  );
}

/** Etiqueta autónoma (la usa Catálogo): pide el modo y lo muestra; nada hasta que responde. */
export function EmissionModeTag() {
  const tag = useEmissionModeTag();
  return tag ? <EmissionModeBadge tag={tag} /> : null;
}
