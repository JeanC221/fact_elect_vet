import { describe, expect, it } from "vitest";
import { annulmentToastTone, dianCheckToastTone } from "@/components/toastTones";
import type { DianCheckResponse } from "@/mappers/dianCheck";

const res = (over: Record<string, unknown>) => over as unknown as DianCheckResponse;

describe("annulmentToastTone (M-25)", () => {
  it("rechazo de la DIAN = error, aceptada = éxito, el resto = advertencia", () => {
    expect(annulmentToastTone("Rejected")).toBe("err");
    expect(annulmentToastTone("Accepted")).toBe("ok");
    expect(annulmentToastTone("Draft")).toBe("warn");
  });
});

describe("dianCheckToastTone (H-10)", () => {
  it("un tono por cada rama del mensaje", () => {
    expect(dianCheckToastTone(res({ result: "throttled" }))).toBe("info");
    expect(dianCheckToastTone(res({ result: "checked", outcome: "accepted" }))).toBe("ok");
    expect(dianCheckToastTone(res({ result: "checked", outcome: "rejected" }))).toBe("err");
    expect(dianCheckToastTone(res({ result: "checked", entry: { status: "Accepted" } }))).toBe("ok");
    expect(dianCheckToastTone(res({ result: "checked", entry: { status: "Rejected" } }))).toBe("err");
    expect(dianCheckToastTone(res({ result: "checked", entry: { status: "Draft" } }))).toBe("warn");
    expect(dianCheckToastTone(res({ result: "checked", entry: null }))).toBe("info");
  });
});
