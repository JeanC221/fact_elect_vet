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
  it("si el nombre ya empieza con el rol («Recepción 2», «Administración»), no se repite el rol", () => {
    expect(readSessionLabel("vet_name=Recepci%C3%B3n%202; vet_role=user")).toEqual({ name: "Recepción 2", role: null });
    expect(readSessionLabel("vet_name=recepcion%203; vet_role=user")).toEqual({ name: "recepcion 3", role: null });
    expect(readSessionLabel("vet_name=Administraci%C3%B3n; vet_role=admin")).toEqual({ name: "Administración", role: null });
  });
  it("un nombre de persona sí lleva el rol, aunque lo contenga en medio", () => {
    expect(readSessionLabel("vet_name=Ana; vet_role=user")?.role).toBe("Recepción");
    expect(readSessionLabel("vet_name=Ana%20de%20Recepci%C3%B3n; vet_role=user")?.role).toBe("Recepción");
  });

  it("el rol de recepción con catálogo se llama así", () => {
    expect(readSessionLabel("vet_name=Luz; vet_role=mapper")).toEqual({ name: "Luz", role: "Recepción con catálogo" });
  });
});
