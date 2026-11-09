import { describe, expect, it } from "vitest";
import { notFound, redirect } from "next/navigation";
import { isNavigationInterrupt } from "./serverActionFailure";

/**
 * Audit 2026-11-04 — the login (and the password change) call `redirect()`
 * inside their server action; `redirect()` works by throwing
 * (`node_modules/next/dist/docs/.../unstable_rethrow.md`), so the forms'
 * `catch {}` painted «Sin conexión con el servidor» for the instant before the
 * navigation landed (reported by Jean on the Preview). Next's own interrupts
 * are not failures.
 */
const thrown = (fn: () => never): unknown => {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error("did not throw");
};

describe("isNavigationInterrupt", () => {
  it("a redirect() or notFound() thrown through the action is navigation, not a failure", () => {
    expect(isNavigationInterrupt(thrown(() => redirect("/")))).toBe(true);
    expect(isNavigationInterrupt(thrown(() => notFound()))).toBe(true);
  });

  it("a real failure (no network, a bug) is not", () => {
    expect(isNavigationInterrupt(new TypeError("Failed to fetch"))).toBe(false);
    expect(isNavigationInterrupt(undefined)).toBe(false);
  });
});
