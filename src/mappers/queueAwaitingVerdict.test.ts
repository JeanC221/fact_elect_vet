import { describe, expect, it } from "vitest";
import { awaitingLiveVerdict } from "@/mappers/queueAwaitingVerdict";

describe("awaitingLiveVerdict · la cola guardada no habla por el servidor", () => {
  it("filas de la sesión sin veredicto y con consulta en vuelo: espera (esqueleto)", () => {
    expect(awaitingLiveVerdict({ status: null, isRefreshing: true, rowCount: 12 })).toBe(true);
  });
  it("sin filas guardadas: la carga inicial ya muestra su esqueleto", () => {
    expect(awaitingLiveVerdict({ status: null, isRefreshing: true, rowCount: 0 })).toBe(false);
  });
  it("con veredicto del servidor (ok o no disponible): muestra las filas", () => {
    expect(awaitingLiveVerdict({ status: "ok", isRefreshing: true, rowCount: 12 })).toBe(false);
    expect(awaitingLiveVerdict({ status: "unavailable", isRefreshing: true, rowCount: 12 })).toBe(false);
  });
  it("sin consulta en vuelo (error de red, otra pestaña la hizo): no oculta la lista para siempre", () => {
    expect(awaitingLiveVerdict({ status: null, isRefreshing: false, rowCount: 12 })).toBe(false);
  });
});
