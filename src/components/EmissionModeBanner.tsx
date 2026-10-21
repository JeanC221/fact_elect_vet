"use client";

import { AlertTriangle, Loader2, RefreshCw } from "lucide-react";
import { EMISSION_GATE_MESSAGES, type EmissionGate } from "@/mappers/emissionModeState";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";

interface EmissionModeBannerProps {
  gate: EmissionGate;
  isRetrying?: boolean;
  onRetry?: () => void;
}

/**
 * Presentational notice for the emission-mode gate. Renders nothing when the
 * mode is confirmed, so the normal path is unchanged for the operator.
 * All copy comes from the pure mapper — this component maps nothing.
 */
export function EmissionModeBanner({ gate, isRetrying = false, onRetry }: EmissionModeBannerProps) {
  const message = EMISSION_GATE_MESSAGES[gate.reason];
  if (!message) return null;

  const loading = gate.reason === "loading" || gate.reason === "catalog_loading";
  const blocking = !gate.canEmit && !loading;
  const tone = loading ? "info" : blocking ? "err" : "warn";

  return (
    <Alert
      tone={tone}
      icon={loading ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      title={message}
      actions={!loading && onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry} disabled={isRetrying}>
          <RefreshCw className={`h-3.5 w-3.5 ${isRetrying ? "animate-spin" : ""}`} aria-hidden="true" />
          {isRetrying ? "Consultando…" : "Reintentar"}
        </Button>
      ) : undefined}
    />
  );
}
