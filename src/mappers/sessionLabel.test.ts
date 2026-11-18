import { describe, expect, it } from "vitest";
import { readSessionLabel } from "@/mappers/sessionLabel";

describe("readSessionLabel (quién tiene la sesión abierta)", () => {
  it("lee el nombre codificado y el rol de las cookies legibles", () => {
    expect(readSessionLabel("a=1; vet_role=user; vet_name=Ana%20P%C3%A9rez")).toEqual({ name: "Ana Pérez", role: "Recepción" });
    expect(readSessionLabel("vet_name=Luz; vet_role=admin")).toEqual({ name: "Luz", role: "Administración" });
  });
  it("sin cookie de nombre (sesión anterior a este cambio) no inventa nada: null", () => {
    expect(readSessionLabel("vet_role=user")).toBeNull();
    expect(readSessionLabel("")).toBeNull();
    expect(readSessionLabel("vet_name=")).toBeNull();
  });
  it("una cookie mal codificada no rompe la barra: null", () => {
    expect(readSessionLabel("vet_name=%E0%A4%A; vet_role=user")).toBeNull();
  });
  it("sin cookie de rol no se adivina el rol: solo el nombre", () => {
    expect(readSessionLabel("vet_name=Ana")).toEqual({ name: "Ana", role: null });
  });
});
