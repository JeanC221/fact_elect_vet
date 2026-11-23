import { describe, expect, it } from "vitest";
import { emailHint } from "@/mappers/emailHint";

describe("emailHint (UX6 · F-04)", () => {
  it.each([
    ["", "Escriba el correo"],
    ["   ", "Escriba el correo"],
    ["ana.gmail.com", "Falta la arroba (@)"],
    ["ana @x.co", "Quite los espacios del correo"],
    ["ana x.co", "Quite los espacios del correo"],
    ["ana@", "Revise el correo: le falta algo después de la arroba"],
    ["ana@x", "Revise el correo: le falta algo después de la arroba"],
  ])("%j → %s", (input, text) => expect(emailHint(input)).toBe(text));
});
