"use client";

import { UserRound } from "lucide-react";
import type { QuickEditFormValues } from "@/mappers/consultationQueue";
import { GENERIC_DOCUMENT } from "@/mappers/siigoExternalMatch";
import { Button } from "./ui/Button";

/**
 * V4.2 (P4): the explicit «Consumidor final» action of the drawer. It only fills the identity
 * fields, so a sale to nobody in particular can go out; the person decides to press it, never
 * the app. Siigo already holds this third party and ignores the body's `customer` for an existing
 * one (`EVIDENCIA_APIS.md §1.14`), so these values are what the app validates and keeps in its
 * history. Defaults of `AUDIT_REPORT.md §11.2-E` (CC, «Consumidor Final»): the `id_type` value of
 * Siigo's own record was measured by key only, never by value (§1.14).
 * D28 does not change: the queue's «Facturar» stays blocked for this document (`emissionEligibility.ts`).
 */
export const FINAL_CONSUMER_PATCH: Partial<QuickEditFormValues> = {
  identificationType: "CC",
  identificationNumber: GENERIC_DOCUMENT,
  personType: "Person",
  firstName: "Consumidor",
  lastName: "Final",
  name: "Consumidor Final",
};

export function QuickEditFinalConsumer({ onApply, disabled }: { onApply: (patch: Partial<QuickEditFormValues>) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted">
      <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={() => onApply(FINAL_CONSUMER_PATCH)}>
        <UserRound className="h-3.5 w-3.5" aria-hidden="true" />
        Consumidor final
      </Button>
      <span>Documento {GENERIC_DOCUMENT}. Se emite desde «Revisar y facturar»; «Facturar» directo no aplica.</span>
    </div>
  );
}
