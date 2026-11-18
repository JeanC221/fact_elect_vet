import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REVOKE_DELAY_MS, saveBlob } from "./browserDownload";

// Vitest runs in `node`: the DOM is a minimal stub that records the order of operations.
describe("saveBlob", () => {
  const calls: string[] = [];
  let anchor: { href: string; download: string; click: () => void };

  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    anchor = { href: "", download: "", click: () => calls.push("click") };
    vi.stubGlobal("document", {
      createElement: () => anchor,
      body: {
        appendChild: () => { calls.push("append"); },
        removeChild: () => { calls.push("remove"); },
      },
    });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => { calls.push("revoke"); });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("agrega el enlace al DOM, hace clic y NO revoca la URL en el mismo turno", () => {
    saveBlob(new Blob(["a"]), "factura-1.pdf");
    expect(anchor.href).toBe("blob:x");
    expect(anchor.download).toBe("factura-1.pdf");
    expect(calls).toEqual(["append", "click", "remove"]);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it("revoca la URL solo después del retraso", () => {
    saveBlob(new Blob(["a"]), "factura-1.pdf");
    vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["append", "click", "remove", "revoke"]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x");
  });
});
