// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REVOKE_DELAY_MS, saveBlob } from "./browserDownload";

describe("saveBlob", () => {
  const calls: string[] = [];
  let anchor: HTMLAnchorElement | null;

  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    anchor = null;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      anchor = this;
      calls.push(document.body.contains(this) ? "click-en-dom" : "click-fuera-del-dom");
    });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn(() => { calls.push("revoke"); });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("hace clic con el enlace en el DOM, lo quita y NO revoca la URL en el mismo turno", () => {
    saveBlob(new Blob(["a"]), "factura-1.pdf");
    expect(calls).toEqual(["click-en-dom"]);
    expect(anchor!.href).toBe("blob:x");
    expect(anchor!.download).toBe("factura-1.pdf");
    expect(document.body.contains(anchor)).toBe(false);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it("revoca la URL solo después del retraso", () => {
    saveBlob(new Blob(["a"]), "factura-1.pdf");
    vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["click-en-dom", "revoke"]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x");
  });
});
