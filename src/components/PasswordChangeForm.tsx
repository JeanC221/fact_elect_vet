"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { isNavigationInterrupt } from "@/mappers/serverActionFailure";
import { Eye, EyeOff, KeyRound, Loader2, OctagonAlert } from "lucide-react";
import { PASSWORD_MIN_LENGTH, authErrorToSpanish, passwordChangeSchema, type PasswordChangeFormValues } from "@/mappers/auth";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, fieldAria, inputClasses } from "@/components/ui/Field";

interface PasswordChangeFormProps {
  /** Email of the session, for password managers only (hidden `username` field). */
  email: string;
  /** Server action invoked with validated values; returns a Spanish error or null (redirect on success). */
  action: (values: PasswordChangeFormValues) => Promise<{ error: string | null }>;
}

const FIELDS = [
  { name: "currentPassword", label: "Contraseña actual", autoComplete: "current-password" },
  { name: "newPassword", label: "Contraseña nueva", autoComplete: "new-password" },
  { name: "confirmPassword", label: "Repita la contraseña nueva", autoComplete: "new-password" },
] as const;

/**
 * T8 (8.8, §13.2-E) — presentational password-change form. Pure UI: no HTTP,
 * no crypto; the injected server action does the change. Same look as
 * `LoginForm`.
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
    let navigating = false;
    try {
      const res = await action(values);
      if (res?.error) setServerError(res.error);
      // undefined on success: the action redirect()s to the dashboard.
    } catch (err) {
      // The action's redirect() arrives as a thrown interrupt: the navigation, not a failure.
      if (isNavigationInterrupt(err)) {
        navigating = true;
        return;
      }
      // Network drop or an error the action rethrew: never a silent no-op.
      setServerError(authErrorToSpanish("default"));
    } finally {
      if (!navigating) setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="w-full space-y-3.5"
      noValidate
    >
      <input type="email" autoComplete="username" value={email} readOnly hidden />

      {FIELDS.map((field) => {
        const error = errors[field.name]?.message;
        const help = field.name === "newPassword" ? `Mínimo ${PASSWORD_MIN_LENGTH} caracteres. Una frase larga sirve, por ejemplo tres palabras.` : undefined;
        return (
          <Field key={field.name} id={field.name} label={field.label} error={error} help={help}>
            <input
              id={field.name}
              type={showPasswords ? "text" : "password"}
              autoComplete={field.autoComplete}
              className={inputClasses(!!error)}
              readOnly={isSubmitting}
              {...fieldAria(field.name, error, !!help)}
              {...register(field.name)}
            />
          </Field>
        );
      })}

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => setShowPasswords((s) => !s)} disabled={isSubmitting} aria-pressed={showPasswords}>
          {showPasswords ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
          {showPasswords ? "Ocultar contraseñas" : "Ver contraseñas"}
        </Button>
      </div>

      {serverError && (
        <Alert tone="err" icon={<OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="No se cambió la contraseña">
          {serverError}
        </Alert>
      )}

      <Button type="submit" variant="primary" size="lg" block disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Guardando…
          </>
        ) : (
          <>
            <KeyRound className="h-4 w-4" aria-hidden="true" /> Guardar contraseña nueva
          </>
        )}
      </Button>
    </form>
  );
}
