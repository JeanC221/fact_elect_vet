import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CredentialsForm, TestResult } from "@/components/CredentialsForm";

const render = (initialMode: "sandbox" | "production", configured = false, canSave?: boolean) =>
  renderToStaticMarkup(
    createElement(CredentialsForm, {
      initialMode,
      canSave,
      configuredMap: { partnerId: configured, username: configured },
      onSave: () => undefined,
      onTestConnection: async () => "ok" as const,
    }),
  );

describe("CredentialsForm (A-05 / M-35 / M-36)", () => {
  it("sin jerga de desarrollo y con los textos aprobados", () => {
    const html = render("production");
    expect(html).not.toContain("stamp.send");
    expect(html).not.toContain(".env");
    expect(html).not.toContain("dejar en blanco");
    expect(html).toContain("Las llaves de Siigo las configura el área que corresponde en el servidor.");
    expect(html).toContain("Para cambiar el modo no hace falta escribirlas.");
    expect(html).not.toContain("Escriba las 3 llaves para guardar");
    expect(html).toContain("Guardar modo de emisión");
    expect(html).toContain("Probar conexión con Siigo");
    expect(html).not.toContain("Ctrl");
  });

  it("modo: dos opciones de radio, con el modo vigente marcado y sin Producción en rojo", () => {
    const html = render("production");
    expect(html).toContain('type="radio"');
    expect(html).toMatch(/value="production"[^>]*checked|checked[^>]*value="production"/);
    expect(html).not.toMatch(/value="sandbox"[^>]*checked/);
    expect(html).toContain("Usar Pruebas");
    expect(html).toContain("Usar Producción");
    expect(html).not.toContain("no llegarán a la DIAN"); // el aviso de «Volver a Pruebas» no va en la vista de Producción
    expect(html).toContain("Las notas crédito sí se envían a la DIAN"); // UX1a: la tarjeta Pruebas lo dice
    expect(html).not.toContain("facturas reales");
    expect(html).not.toContain("status-rejected");
  });

  it("MD3: «Modo actual» sigue a initialMode (el guardado), no a la selección", () => {
    expect(render("sandbox")).toMatch(/Pruebas<span id="emission-mode-current-sandbox"/);
    expect(render("production")).toMatch(/Producción<span id="emission-mode-current-production"/);
  });

  it("llaves ya puestas: «Configurada en el servidor»; sin ellas, nada", () => {
    expect(render("sandbox", true)).toContain("Configurada en el servidor");
    expect(render("sandbox", false)).not.toContain("Configurada en el servidor");
  });

  it("la confirmación del cambio de modo no se pinta hasta pedirla", () => {
    expect(render("sandbox")).not.toContain("alertdialog");
  });

  it("O4: tras una prueba verde avisa que no se guardó; con rechazo o sin respuesta, no", () => {
    const aviso = "Funciona. Esto no las guarda: póngalas en Vercel Producción y haga Redeploy";
    expect(renderToStaticMarkup(createElement(TestResult, { outcome: "ok" }))).toContain(aviso);
    expect(renderToStaticMarkup(createElement(TestResult, { outcome: "rejected" }))).not.toContain("Redeploy");
    expect(renderToStaticMarkup(createElement(TestResult, { outcome: "unavailable" }))).not.toContain("Redeploy");
    expect(render("production")).not.toContain("Redeploy");
  });

  it("PC5: sin haber leído el modo del servidor, «Guardar» queda deshabilitado; con lectura, habilitado", () => {
    const guardar = (html: string) => html.match(/<button[^>]*type="submit"[^>]*>/)?.[0] ?? "";
    expect(guardar(render("sandbox", false, false))).toContain(" disabled=\"\"");
    expect(guardar(render("sandbox", false, true))).not.toContain(" disabled=\"\"");
    expect(guardar(render("sandbox"))).not.toContain(" disabled=\"\"");
  });
});
