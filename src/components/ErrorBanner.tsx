"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import type {
  QuickAction,
  TranslatedError,
} from "@/services/errorTranslator";

interface ErrorBannerProps {
  error: TranslatedError | null;
  retryAttempt: number;
  maxRetries: number;
  onQuickAction: (action: QuickAction) => void;
  onDismiss: () => void;
}

const ACTION_LABELS: Record<string, string> = {
  edit_identification: "Editar ID",
  edit_payments: "Ajustar montos",
  edit_email: "Completar campos",
};

const TONE = { error: "err", warning: "warn", success: "ok" } as const;

export function ErrorBanner({
  error,
  retryAttempt,
  maxRetries,
  onQuickAction,
  onDismiss,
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

  const Icon = error.severity === "warning" ? RefreshCw : AlertTriangle;
  const label = ACTION_LABELS[error.quickAction];

  return (
    <Alert
      tone={TONE[error.severity]}
      icon={<Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      title={error.message}
      actions={
        label ? (
          <Button variant="secondary" size="sm" onClick={() => onQuickAction(error.quickAction)}>
            {label}
          </Button>
        ) : undefined
      }
      onDismiss={onDismiss}
    >
      {error.detail}
    </Alert>
  );
}
