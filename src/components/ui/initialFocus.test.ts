import { describe, expect, it } from "vitest";
import { findInitialFocus } from "@/components/ui/useDialogBehavior";

const root = (hits: Record<string, string>) => ({ querySelector: (s: string) => hits[s] ?? null }) as unknown as ParentNode;

describe("findInitialFocus (UX6 · F-01)", () => {
  it("toma el primer selector que encuentre algo, en el orden dado", () => {
    expect(findInitialFocus(root({ "[aria-invalid]": "campo", h2: "titulo" }), ["[aria-invalid]", "h2"])).toBe("campo");
    expect(findInitialFocus(root({ h2: "titulo" }), ["[aria-invalid]", "h2"])).toBe("titulo");
  });
  it("sin coincidencias → null (el diálogo cae en su primer enfocable de siempre)", () => {
    expect(findInitialFocus(root({}), ["[aria-invalid]"])).toBeNull();
    expect(findInitialFocus(root({}), undefined)).toBeNull();
  });
});
