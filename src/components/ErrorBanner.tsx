"use client";

import { AlertTriangle, Clock, RefreshCw, ServerCrash, WifiOff } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import type { QueueConnectionNotice } from "@/hooks/queueConnectionNotice";
import type {
  QuickAction,
  TranslatedError,
} from "@/services/errorTranslator";

interface ErrorBannerProps {
  error: TranslatedError | QueueConnectionNotice | null;
  retryAttempt: number;
  maxRetries: number;
  onQuickAction: (action: QuickAction) => void;
  onDismiss: () => void;
  /** Q-06: «Reintentar ahora» en los avisos de conexión que lo admiten. */
  onRetry?: () => void;
  /** El texto técnico del servidor se muestra solo a administración. */
  isAdmin?: boolean;
}

const ACTION_LABELS: Record<string, string> = {
  edit_identification: "Editar ID",
  edit_payments: "Ajustar montos",
  edit_email: "Completar campos",
  reload: "Recargar",
};

const TONE = { error: "err", warning: "warn", success: "ok" } as const;

export function ErrorBanner({
  error,
  retryAttempt,
  maxRetries,
  onQuickAction,
  onDismiss,
  onRetry,
  isAdmin = false,
}: ErrorBannerProps) {
  if (!error && retryAttempt === 0) return null;

  if (retryAttempt > 0) {
    return (
      <Alert
        tone="warn"
        icon={<RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />}
        title="Servidor de facturación ocupado."
        onDismiss={onDismiss}
      >
        Reintentando ({retryAttempt}/{maxRetries})…
      </Alert>
    );
  }

  if (!error) return null;

  const conn = "kind" in error ? error : null;
  const Icon = conn
    ? { offline: WifiOff, rate_limited: Clock, provet_down: AlertTriangle, server_down: ServerCrash, other: RefreshCw }[conn.kind]
    : error.severity === "warning" ? RefreshCw : AlertTriangle;
  const label = ACTION_LABELS[error.quickAction];
  const retry = conn?.canRetryNow && onRetry ? (
    <Button variant="secondary" size="sm" onClick={onRetry}>
      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
      {conn.kind === "server_down" ? "Reintentar" : "Reintentar ahora"}
    </Button>
  ) : null;

  return (
    <Alert
      tone={TONE[error.severity]}
      icon={<Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      title={error.message}
      actions={
        label || retry ? (
          <>
            {label && (
              <Button variant="secondary" size="sm" onClick={() => onQuickAction(error.quickAction)}>
                {label}
              </Button>
            )}
            {retry}
          </>
        ) : undefined
      }
      detail={isAdmin && conn?.technical ? conn.technical : undefined}
      detailLabel="Detalle para el administrador"
      onDismiss={onDismiss}
    >
      {error.detail}
    </Alert>
  );
}
