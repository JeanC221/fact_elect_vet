import { unstable_rethrow } from "next/navigation";

/**
 * Audit 2026-11-04 — `redirect()`/`notFound()` inside a server action reach the
 * caller as a thrown framework interrupt (`next/navigation`'s
 * `unstable_rethrow` docs). For a form awaiting the action that is the
 * navigation under way, never «sin conexión». `unstable_rethrow` throws exactly
 * for those interrupts, so its throw is the test.
 */
export function isNavigationInterrupt(err: unknown): boolean {
  try {
    unstable_rethrow(err);
    return false;
  } catch {
    return true;
  }
}
