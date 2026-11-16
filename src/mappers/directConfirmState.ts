import type { EmitReadinessKind } from "@/mappers/quickEmitReadiness";

/**
 * Plan D · D2 (`docs/PLAN_FACTURAR_DIRECTO.md` §4.1). State machine of the inline «Facturar»
 * confirmation: ONE per tab (never one per row), pure. The only way to the «emit» effect is
 * `confirm` on the row being confirmed, with its current reading still `ready` and the same
 * signature captured by `ask`. `emitting` ignores everything except `settled`: the
 * queue's polling (EN_PROCESO from our own claim, the row leaving) never cancels an emission.
 * No rule of eligibility lives here: `kind`/`signature` come from `rowEmitReadiness`.
 */

/** What this machine needs from `rowEmitReadiness(row, ctx)`; `undefined` = row not on the page. */
export interface RowReading { kind: EmitReadinessKind; signature: string }

/** Why a confirmation went back to idle. `changed`/`not_ready`/`gone` come from the data; the rest from the user or the page. */
export type CancelReason = "user" | "tab" | "drawer" | "mobile" | "session" | "changed" | "not_ready" | "gone";

export interface CancelNotice { id: string; reason: CancelReason }

export type DirectConfirmState =
  | { phase: "idle"; last?: CancelNotice }
  | { phase: "confirming"; id: string; signature: string }
  | { phase: "emitting"; id: string; signature: string };

export type DirectConfirmAction =
  | { type: "ask"; id: string; reading: RowReading | undefined }
  /** Cancelar, Esc, click/focus outside (`user`); tab change, drawer open, mobile view, session expired. */
  | { type: "cancel"; reason: Extract<CancelReason, "user" | "tab" | "drawer" | "mobile" | "session"> }
  /** Readings of the rows on the page after a poll, filter, sort or page change. */
  | { type: "rowsChanged"; readings: ReadonlyMap<string, RowReading> }
  | { type: "confirm"; id: string; reading: RowReading | undefined }
  /** The emission answered (any outcome). No id: one emission per tab (§3), and a mismatched id must never strand the tab in `emitting`. */
  | { type: "settled" };

/** The single side effect: send this row's direct emission. The wiring (D6) runs it once per effect. */
export interface EmitEffect { type: "emit"; id: string; signature: string }

export interface DirectConfirmStep { state: DirectConfirmState; effect: EmitEffect | null }

export const IDLE: DirectConfirmState = { phase: "idle" };

const stay = (state: DirectConfirmState): DirectConfirmStep => ({ state, effect: null });
const toIdle = (id: string, reason: CancelReason): DirectConfirmStep => stay({ phase: "idle", last: { id, reason } });

/** Why the confirmed row is no longer emittable, or `null` while it still is (same signature, still `ready`). */
function staleReason(signature: string, reading: RowReading | undefined): CancelReason | null {
  if (!reading) return "gone";
  if (reading.kind !== "ready") return "not_ready";
  return reading.signature === signature ? null : "changed";
}

export function stepDirectConfirm(state: DirectConfirmState, action: DirectConfirmAction): DirectConfirmStep {
  if (state.phase === "emitting") {
    return action.type === "settled" ? stay(IDLE) : stay(state);
  }
  switch (action.type) {
    case "ask":
      if (action.reading?.kind === "ready") return stay({ phase: "confirming", id: action.id, signature: action.reading.signature });
      // A click on the row being confirmed that is no longer ready drops the stale strip now, not at the next poll.
      return state.phase === "confirming" && action.id === state.id ? toIdle(state.id, staleReason(state.signature, action.reading) ?? "not_ready") : stay(state);
    case "cancel":
      return state.phase === "confirming" ? toIdle(state.id, action.reason) : stay(state);
    case "rowsChanged": {
      if (state.phase !== "confirming") return stay(state);
      const reason = staleReason(state.signature, action.readings.get(state.id));
      return reason ? toIdle(state.id, reason) : stay(state);
    }
    case "confirm": {
      if (state.phase !== "confirming" || action.id !== state.id) return stay(state);
      const reason = staleReason(state.signature, action.reading);
      if (reason) return toIdle(state.id, reason);
      return { state: { phase: "emitting", id: state.id, signature: state.signature }, effect: { type: "emit", id: state.id, signature: state.signature } };
    }
    case "settled":
      return stay(state);
  }
}

/** `useReducer` form. The effect is the transition into `emitting`; the wiring must run it once (ref guard, §3). */
export const reduceDirectConfirm = (state: DirectConfirmState, action: DirectConfirmAction): DirectConfirmState => stepDirectConfirm(state, action).state;

/** §4.1/§4.3: text for the queue's `aria-live` and the row. `not_ready` says nothing: the row's own note explains it. */
export function cancelAnnouncement(notice: CancelNotice | undefined): string | null {
  if (!notice || notice.reason === "not_ready") return null;
  if (notice.reason === "changed") return "Cambió en Provet o en el estado · revise";
  return `Se canceló la confirmación de #${notice.id}`;
}
