import type { EnvironmentMode } from "@/mappers/credentials";

/**
 * Plan UX · UX1a (G-06, textos aprobados por Jean el 2026-11-23): en Pruebas las facturas no van a la DIAN, pero las
 * notas crédito SIEMPRE se envían (`stamp.send: true`, DIAN Resolución 000042, también en sandbox). Una sola fuente
 * para el aviso de los diálogos de anulación y de nota crédito parcial. Solo texto: no decide nada.
 */
export const SANDBOX_CREDIT_NOTE_WARNING = "Está en modo Pruebas, pero la nota crédito sí se envía a la DIAN.";
export const UNCONFIRMED_CREDIT_NOTE_WARNING = "No se pudo confirmar el modo. Si está en Pruebas, la nota crédito igual se envía a la DIAN.";

/** Qué aviso lleva el diálogo: `null` = ninguno (Producción confirmado). Nunca se afirma «Pruebas» sin que el servidor lo haya confirmado. */
export type CreditNoteModeNote = "sandbox" | "unconfirmed" | null;

export function creditNoteModeNote(gate: { mode: EnvironmentMode; modeConfirmed: boolean }): CreditNoteModeNote {
  if (!gate.modeConfirmed) return "unconfirmed";
  return gate.mode === "sandbox" ? "sandbox" : null;
}
