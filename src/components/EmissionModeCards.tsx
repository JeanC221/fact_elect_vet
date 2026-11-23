import { FlaskConical, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import type { EnvironmentMode } from "@/mappers/credentials";

interface EmissionModeCardsProps {
  /** Modo seleccionado en el formulario. */
  mode: EnvironmentMode;
  /** Modo vigente en el servidor: solo ese lleva «Modo actual». */
  initialMode: EnvironmentMode;
  disabled: boolean;
  onChange: (mode: EnvironmentMode) => void;
}

interface CardInfo {
  name: string;
  icon: ReactNode;
  llega: boolean;
  head: string;
  foot: string;
  radio: string;
}

const ICON = "h-4 w-4 shrink-0";
const CARDS: Record<EnvironmentMode, CardInfo> = {
  sandbox: {
    name: "Pruebas",
    icon: <FlaskConical className={ICON} aria-hidden="true" />,
    llega: false,
    head: "bg-mode-test-soft text-mode-test-ink",
    foot: "Solo para practicar facturas. Las facturas quedan en Siigo y no van a la DIAN. Las notas crédito sí se envían a la DIAN.",
    radio: "Usar Pruebas",
  },
  production: {
    name: "Producción",
    icon: <ShieldCheck className={ICON} aria-hidden="true" />,
    llega: true,
    head: "bg-status-accepted-bg text-status-accepted-text",
    foot: "Es el modo de trabajo normal.",
    radio: "Usar Producción",
  },
};
const ORDER: EnvironmentMode[] = ["sandbox", "production"];

function Answer({ question, yes }: { question: string; yes: boolean }) {
  return (
    <span className="flex items-center justify-between gap-2 text-[13px]">
      <span className="text-muted">{question}</span>
      <span className={`font-semibold ${yes ? "text-status-accepted-text" : "text-mode-test-ink"}`}>{yes ? "Sí" : "No"}</span>
    </span>
  );
}

function cardClasses(selected: boolean, disabled: boolean): string {
  const tone = selected ? "border-clinical-blue ring-1 ring-inset ring-clinical-blue" : "border-input-border hover:bg-cool-grey";
  return `flex cursor-pointer flex-col overflow-hidden rounded-md border bg-pure-white has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-clinical-blue ${tone}${disabled ? " cursor-not-allowed opacity-50" : ""}`;
}

/** Tarjetas de modo (MD3, A-03): cada una responde lo mismo («¿Llega a la DIAN?», «¿Tiene validez legal?») y es un radio real. */
export function EmissionModeCards({ mode, initialMode, disabled, onChange }: EmissionModeCardsProps) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {ORDER.map((m) => {
        const c = CARDS[m];
        return (
          <label key={m} className={cardClasses(mode === m, disabled)}>
            <span className={`flex items-center gap-2 px-3 py-2 text-sm font-semibold ${c.head}`}>
              {c.icon}
              {c.name}
              {initialMode === m && <span id={`emission-mode-current-${m}`} className="ml-auto rounded-sm bg-pure-white px-1.5 py-0.5 text-xs font-semibold text-slate-text">Modo actual</span>}
            </span>
            <span className="flex flex-col gap-1 px-3 py-2">
              <Answer question="¿Las facturas llegan a la DIAN?" yes={c.llega} />
              <Answer question="¿Las facturas tienen validez legal?" yes={c.llega} />
            </span>
            <span className="px-3 pb-2 text-[13px] text-muted">{c.foot}</span>
            <span className="mt-auto flex items-center gap-2 border-t border-grid-line px-3 py-2 text-sm font-medium text-slate-text">
              <input
                type="radio"
                name="emission-mode"
                aria-labelledby={`emission-mode-${m}`}
                aria-describedby={initialMode === m ? `emission-mode-current-${m}` : undefined}
                value={m}
                checked={mode === m}
                onChange={() => onChange(m)}
                disabled={disabled}
                className="h-4 w-4 shrink-0 accent-clinical-blue"
              />
              <span id={`emission-mode-${m}`}>{c.radio}</span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
