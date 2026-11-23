import { describe, expect, it } from "vitest";
import { STAFF_EMAIL_DOMAIN, parseUsername, usernameToEmail } from "@/mappers/staffUsername";
import { parseEmail } from "@/mappers/staffAdminRules";

describe("staffUsername — el usuario escrito, sin dominio", () => {
  it("el dominio fijo es 38plus.com", () => expect(STAFF_EMAIL_DOMAIN).toBe("38plus.com"));

  it.each([
    ["ana", "ana@38plus.com"],
    ["  Ana.Perez  ", "ana.perez@38plus.com"],
    ["recepcion_2", "recepcion_2@38plus.com"],
    ["jean-carlo", "jean-carlo@38plus.com"],
  ])("«%s» → %s (minúsculas, sin espacios en los extremos)", (raw, email) => {
    expect(usernameToEmail(raw)).toBe(email);
    expect(parseEmail(usernameToEmail(raw) ?? "")).toBe(email); // lo que la base y el servidor aceptan
  });

  it.each([
    ["", "vacío"],
    ["a", "una sola letra"],
    ["ana@38plus.com", "con arroba: ya lleva el dominio"],
    ["ana@", "con arroba"],
    ["ana perez", "con espacio"],
    [".ana", "empieza con punto"],
    ["ana.", "termina con punto"],
    ["ana​", "carácter invisible"],
    ["añ", "letra fuera de a-z"],
    ["x".repeat(41), "más de 40"],
  ])("«%s» se rechaza (%s)", (raw) => {
    expect(usernameToEmail(raw)).toBeNull();
    expect(parseUsername(raw).ok).toBe(false);
  });

  it("el rechazo por arroba dice cómo corregirlo", () => {
    const r = parseUsername("ana@38plus.com");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/sin @/i);
  });
});
