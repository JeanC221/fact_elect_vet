"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, KeyRound, Loader2 } from "lucide-react";
import { PASSWORD_MIN_LENGTH, authErrorToSpanish, passwordChangeSchema, type PasswordChangeFormValues } from "@/mappers/auth";

interface PasswordChangeFormProps {
  /** Email of the session, for password managers only (hidden `username` field). */
  email: string;
  /** Server action invoked with validated values; returns a Spanish error or null (redirect on success). */
  action: (values: PasswordChangeFormValues) => Promise<{ error: string | null }>;
}

const INPUT =
  "w-full rounded-md border border-grid-line bg-pure-white px-2 py-1 text-sm text-slate-text focus:border-clinical-blue focus:outline-none disabled:opacity-50";
const LABEL = "text-xs font-medium text-muted";
const ERROR = "text-2xs text-status-rejected-text";

const FIELDS = [
  { name: "currentPassword", label: "Contraseña actual", autoComplete: "current-password" },
  { name: "newPassword", label: "Contraseña nueva", autoComplete: "new-password" },
  { name: "confirmPassword", label: "Repita la contraseña nueva", autoComplete: "new-password" },
] as const;

/**
 * T8 (8.8, §13.2-E) — presentational password-change form. Pure UI: no HTTP,
 * no crypto; the injected server action does the change. Same look as
 * `LoginForm`. Ctrl/Cmd+Enter to submit.
 */
export function PasswordChangeForm({ email, action }: PasswordChangeFormProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPasswords, setShowPasswords] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PasswordChangeFormValues>({
    resolver: zodResolver(passwordChangeSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });

  const onSubmit = async (values: PasswordChangeFormValues) => {
    setIsSubmitting(true);
    setServerError(null);
    try {
      const res = await action(values);
      if (res?.error) setServerError(res.error);
      // undefined on success: the action redirect()s to the dashboard.
    } catch {
      // Network drop or an error the action rethrew: never a silent no-op.
      setServerError(authErrorToSpanish("default"));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="w-full space-y-3"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          handleSubmit(onSubmit)();
        }
      }}
    >
      <input type="email" autoComplete="username" value={email} readOnly hidden />

      {FIELDS.map((field) => (
        <div key={field.name} className="space-y-1">
          <label htmlFor={field.name} className={LABEL}>
            {field.label}
          </label>
          <input
            id={field.name}
            type={showPasswords ? "text" : "password"}
            autoComplete={field.autoComplete}
            className={INPUT}
            disabled={isSubmitting}
            {...register(field.name)}
          />
          {errors[field.name] && <p className={ERROR}>{errors[field.name]?.message}</p>}
        </div>
      ))}

      <div className="flex items-center justify-between text-2xs text-muted">
        <span>Mínimo {PASSWORD_MIN_LENGTH} caracteres. Una frase larga sirve.</span>
        <button
          type="button"
          onClick={() => setShowPasswords((s) => !s)}
          disabled={isSubmitting}
          className="px-1 hover:text-clinical-blue disabled:opacity-40"
        >
          {showPasswords ? "Ocultar" : "Ver"}
        </button>
      </div>

      {serverError && (
        <div className="flex items-start gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg px-2 py-2 text-xs text-status-rejected-text">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{serverError}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-clinical-blue px-3 py-2 text-sm font-semibold text-white hover:bg-clinical-blue-hover active:bg-clinical-blue-active disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Guardando...
          </>
        ) : (
          <>
            <KeyRound className="h-4 w-4" /> Cambiar contraseña
          </>
        )}
      </button>
    </form>
  );
}
