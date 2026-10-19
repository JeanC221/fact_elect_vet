import { describe, expect, it } from "vitest";
import { shouldConfirmOnShortcut } from "@/components/CreditNoteModal";
import { isClaimConflict } from "@/services/errorTranslator";
import { SiigoApiError } from "@/services/siigoApi";

const ctrlEnter = { key: "Enter", ctrlKey: true, metaKey: false };

describe("CreditNoteModal shortcut (M.9)", () => {
  it("Ctrl+Enter confirms an idle modal", () => {
    expect(shouldConfirmOnShortcut(ctrlEnter, { hasRow: true, isSubmitting: false })).toBe(true);
  });
  it("Cmd+Enter confirms too", () => {
    expect(shouldConfirmOnShortcut({ key: "Enter", ctrlKey: false, metaKey: true }, { hasRow: true, isSubmitting: false })).toBe(true);
  });
  it("does nothing while submitting (no second POST with a new key)", () => {
    expect(shouldConfirmOnShortcut(ctrlEnter, { hasRow: true, isSubmitting: true })).toBe(false);
  });
  it("does nothing without a row, without the modifier, or on another key", () => {
    expect(shouldConfirmOnShortcut(ctrlEnter, { hasRow: false, isSubmitting: false })).toBe(false);
    expect(shouldConfirmOnShortcut({ key: "Enter", ctrlKey: false, metaKey: false }, { hasRow: true, isSubmitting: false })).toBe(false);
    expect(shouldConfirmOnShortcut({ key: "a", ctrlKey: true, metaKey: false }, { hasRow: true, isSubmitting: false })).toBe(false);
  });
});

describe("isClaimConflict (M.9)", () => {
  it("is true only for a 409 SiigoApiError", () => {
    expect(isClaimConflict(new SiigoApiError("credit_note_already_claimed", "x", 409))).toBe(true);
    expect(isClaimConflict(new SiigoApiError("default", "x", 500))).toBe(false);
    expect(isClaimConflict(new Error("409"))).toBe(false);
    expect(isClaimConflict(null)).toBe(false);
  });
});
