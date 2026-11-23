/** UX6 · F-04 — la pista del correo según lo que de verdad falla (el Zod sigue siendo el único juez; esto solo redacta). */
export function emailHint(email: string): string {
  const v = email.trim();
  if (v === "") return "Escriba el correo";
  if (/\s/.test(v)) return "Quite los espacios del correo";
  if (!v.includes("@")) return "Falta la arroba (@)";
  return "Revise el correo: le falta algo después de la arroba";
}
