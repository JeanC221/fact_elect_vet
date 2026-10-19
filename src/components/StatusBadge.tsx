import { AlertTriangle, Ban, CheckCircle2, Clock } from "lucide-react";
import type { InvoiceStatus } from "@/mappers/consultationQueue";
import { Badge, type BadgeTone } from "@/components/ui/Badge";

const STATUS_CONFIG: Record<
  InvoiceStatus,
  { label: string; tone: BadgeTone; Icon: typeof Clock }
> = {
  Accepted: {
    label: "Aceptada",
    tone: "ok",
    Icon: CheckCircle2,
  },
  Draft: {
    label: "Borrador",
    tone: "warn",
    Icon: Clock,
  },
  Rejected: {
    label: "Rechazada por la DIAN",
    tone: "err",
    Icon: AlertTriangle,
  },
  Annulled: {
    label: "Anulada",
    tone: "neutral",
    Icon: Ban,
  },
};

/**
 * Presentational DIAN status badge.
 * Pure: no state, no side effects, no data mapping.
 */
export function StatusBadge({ status }: { status: InvoiceStatus }) {
  const { label, tone, Icon } = STATUS_CONFIG[status];
  return (
    <Badge tone={tone} icon={<Icon className="h-3 w-3" aria-hidden="true" />}>
      {label}
    </Badge>
  );
}
