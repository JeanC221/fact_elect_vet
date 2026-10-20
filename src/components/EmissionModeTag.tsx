"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { emissionModeTag, type EmissionModeTag as Tag } from "@/mappers/emissionModeState";
import { credentialsConfigSchema } from "@/mappers/credentials";
import { apiRequest } from "@/services/apiClient";

/** Mismo color en toda la app (Q-10): Producción verde, Pruebas ámbar, sin verificar rojo. */
const TONE: Record<Tag["kind"], BadgeTone> = { production: "ok", sandbox: "warn", unknown: "err" };

const ICON = {
  production: CheckCircle2,
  sandbox: AlertTriangle,
  unknown: HelpCircle,
} as const;

/** Lo que significa cada modo, para el cursor y los lectores de pantalla. */
const MEANING: Record<Tag["kind"], string> = {
  production: "Las facturas se envían a la DIAN y tienen validez legal.",
  sandbox: "Las facturas NO llegan a la DIAN. Solo para practicar.",
  unknown: "No se pudo confirmar si la app emite en Pruebas o en Producción.",
};

/**
 * Modo de emisión que informa el SERVIDOR, o `null` mientras la petición no termina
 * (nunca se muestra una suposición). Compartido por la etiqueta y la franja del menú.
 */
export function useEmissionModeTag(): Tag | null {
  const [tag, setTag] = useState<Tag | null>(null);
  useEffect(() => {
    let active = true;
    apiRequest("/api/emission-mode", { cache: "no-store" })
      .then(({ ok, data }) => {
        const parsed = ok ? credentialsConfigSchema.safeParse(data) : null;
        return emissionModeTag(parsed?.success ? parsed.data.mode : null);
      })
      .catch(() => emissionModeTag(null))
      .then((next) => { if (active) setTag(next); });
    return () => { active = false; };
  }, []);
  return tag;
}

/** Etiqueta con ícono + texto + explicación (Q-10). `compact`: bajo 1280 px solo el modo («Producción»); el texto largo queda en el title. `data-mode` lo usan las pruebas y las capturas. */
export function EmissionModeBadge({ tag, compact = false }: { tag: Tag; compact?: boolean }) {
  const Icon = ICON[tag.kind];
  return (
    <span data-mode={tag.kind} title={MEANING[tag.kind]}>
      <Badge tone={TONE[tag.kind]} icon={<Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}>
        {compact ? (
          <>
            <span className="xl:hidden">{tag.label.split(" · ")[0]}</span>
            <span className="hidden xl:inline">{tag.label}</span>
          </>
        ) : (
          tag.label
        )}
        <span className="sr-only">. {MEANING[tag.kind]}</span>
      </Badge>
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
      className={`flex items-center gap-2 border-b px-4 py-1.5 text-[13px] ${unknown ? "border-status-rejected-border bg-status-rejected-bg text-status-rejected-text" : "border-status-draft-border bg-status-draft-bg text-status-draft-text"}`}
    >
      {unknown ? <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> : <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />}
      {unknown ? (
        <span><b>No se pudo confirmar el modo.</b> La emisión queda bloqueada hasta confirmarlo. Recargue la página.</span>
      ) : (
        <span><b>Modo Pruebas:</b> nada de lo que emita llega a la DIAN ni tiene validez legal. Úselo solo para practicar.</span>
      )}
    </div>
  );
}

/** Etiqueta autónoma (la usa Catálogo): pide el modo y lo muestra; nada hasta que responde. */
export function EmissionModeTag() {
  const tag = useEmissionModeTag();
  return tag ? <EmissionModeBadge tag={tag} /> : null;
}
