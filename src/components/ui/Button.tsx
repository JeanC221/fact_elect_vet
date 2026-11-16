import type { ComponentPropsWithRef } from "react";

export type ButtonVariant = "primary" | "secondary" | "tonal" | "danger" | "ghost" | "icon";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-md border font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "border-transparent bg-clinical-blue text-pure-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active",
  secondary: "border-input-border bg-pure-white text-slate-text hover:bg-cool-grey",
  tonal: "border-info-border bg-info-bg text-info-text hover:bg-info-border active:bg-info-border",
  danger: "border-transparent bg-danger text-pure-white hover:bg-danger-hover",
  ghost: "border-transparent bg-transparent text-clinical-blue hover:bg-info-bg",
  icon: "border-transparent bg-transparent text-muted hover:bg-cool-grey hover:text-slate-text",
};

// Alturas del sistema (§15.3): 28 en tablas · 32 normal · 40 acción principal de un panel o ventana.
const SIZE: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-xs",
  md: "h-8 px-3 text-[13px]",
  lg: "h-10 px-4 text-sm",
};
const ICON_SIZE: Record<ButtonSize, string> = { sm: "h-7 w-7", md: "h-8 w-8", lg: "h-10 w-10" };

/** Clases de un botón; exportada para `<a>`/`<Link>` con aspecto de botón y para tests. */
export function buttonClasses({
  variant = "secondary",
  size = "md",
  block = false,
}: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean } = {}): string {
  const dims = variant === "icon" ? ICON_SIZE[size] : SIZE[size];
  return [BASE, VARIANT[variant], dims, block ? "w-full" : ""].filter(Boolean).join(" ");
}

interface ButtonProps extends ComponentPropsWithRef<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
}

/** `type="button"` por defecto (nunca envía un formulario por accidente). El icono debe llevar `aria-label`. */
export function Button({ variant, size, block, className, type = "button", ...rest }: ButtonProps) {
  const classes = buttonClasses({ variant, size, block });
  return <button type={type} className={className ? `${classes} ${className}` : classes} {...rest} />;
}
