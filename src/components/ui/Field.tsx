import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

/** Campo de texto del sistema (§15.3): 34 px, borde `input-border`; con error, borde `danger` grueso. El foco lo pone el anillo global. */
export function inputClasses(invalid = false): string {
  const border = invalid ? "border-danger ring-1 ring-inset ring-danger" : "border-input-border";
  return `h-[34px] w-full rounded-md border bg-pure-white px-2.5 text-sm text-slate-text read-only:bg-cool-grey read-only:text-muted disabled:opacity-50 ${border}`;
}

/** Lista desplegable con el mismo aspecto que un campo. Aparte porque `read-only:` también alcanza a los `<select>`. */
export function selectClasses(invalid = false): string {
  const border = invalid ? "border-danger ring-1 ring-inset ring-danger" : "border-input-border";
  return `h-[34px] w-full rounded-md border bg-pure-white px-2 text-sm text-slate-text disabled:opacity-50 ${border}`;
}

/** Error de un campo: 12 px, negrita, con ícono (no solo color). Ligar con `aria-describedby`. */
export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-center gap-1 text-xs font-semibold text-status-rejected-text">
      <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

interface FieldProps {
  id: string;
  label: string;
  /** Mensaje de error; si existe reemplaza a `help`. */
  error?: string;
  help?: ReactNode;
  children: ReactNode;
}

/** Etiqueta (13 px) + control + ayuda o error. */
export function Field({ id, label, error, help, children }: FieldProps) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[13px] font-medium text-slate-text">
        {label}
      </label>
      {children}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : help ? <p id={`${id}-help`} className="text-xs text-muted">{help}</p> : null}
    </div>
  );
}

/** Atributos de accesibilidad de un control con `Field`. */
export function fieldAria(id: string, error: string | undefined, hasHelp = false) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${id}-error` : hasHelp ? `${id}-help` : undefined } as const;
}
