"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { isNavigationInterrupt } from "@/mappers/serverActionFailure";
import { AlertTriangle, Clock, Eye, EyeOff, Loader2, LogIn, OctagonAlert, WifiOff } from "lucide-react";
import { authErrorToSpanish, loginFormSchema, type LoginFormValues } from "@/mappers/auth";
import { Alert, type AlertTone } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, fieldAria, inputClasses } from "@/components/ui/Field";

/** `locked`: pausa por intentos fallidos (aviso ámbar, no error de la persona). */
export type LoginActionResult = { error: string | null; kind?: "locked" };

interface LoginFormProps {
  /** Server action invoked with validated values; returns a Spanish error or null (redirect on success). */
  action: (values: LoginFormValues) => Promise<LoginActionResult>;
}

interface Notice {
  tone: AlertTone;
  title: string;
  text: string;
  hint?: string;
  icon: "stop" | "clock" | "offline";
}

const NOTICE_ICON = {
  stop: <OctagonAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />,
  clock: <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />,
  offline: <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />,
};

const OFFLINE_NOTICE: Notice = {
  tone: "err",
  icon: "offline",
  title: "Sin conexión con el servidor",
  text: "El intento no llegó: no cuenta como contraseña equivocada. Revise el internet de este equipo e intente de nuevo.",
};

/** Envuelve el texto del servidor (sin tocarlo) con título y qué hacer. */
function noticeFor(res: LoginActionResult & { error: string }): Notice {
  if (res.kind === "locked") {
    return {
      tone: "warn",
      icon: "clock",
      title: "Entrada en pausa por seguridad",
      text: res.error,
      hint: "Si no recuerda la contraseña, pídale al área que corresponde una temporal en vez de seguir probando.",
    };
  }
  const wrongCredentials = res.error === authErrorToSpanish("invalid_credentials");
  return {
    tone: "err",
    icon: "stop",
    title: "No pudo entrar",
    text: res.error,
    hint: wrongCredentials ? "¿Olvidó la contraseña? Pídale al área que corresponde una contraseña temporal." : undefined,
  };
}

/**
 * Presentational employee login form.
 * Pure UI: no direct HTTP, no crypto. Delegates to the injected server action.
 * Clinical palette, 1-column, rounded-md (6px).
 */
export function LoginForm({ action }: LoginFormProps) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setIsSubmitting(true);
    setNotice(null);
    let navigating = false;
    try {
      const res = await action(values);
      if (res?.error) {
        setNotice(noticeFor({ ...res, error: res.error }));
        setFocus("password");
      }
      // res is undefined when the server action calls redirect("/") on success.
      // Next.js intercepts the redirect and navigates to the dashboard automatically.
    } catch (err) {
      // El redirect("/") de la acción llega como excepción: es la entrada en curso, no «sin conexión».
      if (isNavigationInterrupt(err)) {
        navigating = true;
        return;
      }
      // Sin red la petición no llega: nunca un no-op silencioso (el intento no se cuenta).
      setNotice(OFFLINE_NOTICE);
    } finally {
      if (!navigating) setIsSubmitting(false);
    }
  };

  const emailError = errors.email?.message;
  const passwordError = errors.password?.message;

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="w-full space-y-3.5"
      noValidate
    >
      <Field id="email" label="Correo" error={emailError}>
        <input
          id="email"
          type="email"
          autoComplete="username"
          autoFocus
          className={inputClasses(!!emailError)}
          readOnly={isSubmitting}
          {...fieldAria("email", emailError)}
          {...register("email")}
        />
      </Field>

      <Field
        id="password"
        label="Contraseña"
        error={passwordError}
        help={
          <span role="status" aria-live="polite" className="flex items-center gap-1 font-semibold text-status-draft-text">
            {capsLock && (
              <>
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Bloq Mayús está activado
              </>
            )}
          </span>
        }
      >
        <div className="relative">
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            className={`${inputClasses(!!passwordError)} pr-[76px]`}
            readOnly={isSubmitting}
            {...fieldAria("password", passwordError, true)}
            {...register("password", { onBlur: () => setCapsLock(false) })}
            onKeyDown={(e) => setCapsLock(e.getModifierState("CapsLock"))}
            onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
          />
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setShowPassword((s) => !s)}
            disabled={isSubmitting}
            aria-pressed={showPassword}
            className="absolute right-[3px] top-[3px]"
          >
            {showPassword ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            {showPassword ? "Ocultar" : "Ver"}
          </Button>
        </div>
      </Field>

      {notice && (
        <Alert tone={notice.tone} icon={NOTICE_ICON[notice.icon]} title={notice.title}>
          {notice.text}
          {notice.hint && <div className="mt-1">{notice.hint}</div>}
        </Alert>
      )}

      <Button type="submit" variant="primary" size="lg" block disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Entrando…
          </>
        ) : (
          <>
            <LogIn className="h-4 w-4" aria-hidden="true" /> Iniciar sesión
          </>
        )}
      </Button>
    </form>
  );
}
