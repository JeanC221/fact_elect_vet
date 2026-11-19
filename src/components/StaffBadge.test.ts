import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StaffName } from "@/components/StaffBadge";

const html = (name: string | null | undefined, size?: "sm") => renderToStaticMarkup(createElement(StaffName, { name, size }));

describe("StaffName (EM2)", () => {
  it("pinta la chapa y SIEMPRE el nombre al lado", () => {
    const h = html("Ana Pérez");
    expect(h).toContain(">AP<");
    expect(h).toContain("Ana Pérez");
    expect(h).toContain('aria-hidden="true"');
  });
  it("sin nombre ⇒ «—», sin chapa", () => {
    for (const v of [null, undefined, "", "  "]) {
      const h = html(v);
      expect(h).toContain("—");
      expect(h).not.toContain("data-staff-chip");
    }
  });
  it("solo emoji ⇒ el nombre sin chapa", () => {
    const h = html("🐶");
    expect(h).toContain("🐶");
    expect(h).not.toContain("data-staff-chip");
  });
  it("tamaño sm = 20 px", () => {
    expect(html("Ana Pérez", "sm")).toContain("h-5 w-5");
    expect(html("Ana Pérez")).toContain("h-6 w-6");
  });
});
