/**
 * Quién tiene la sesión abierta en este navegador, para mostrarlo en la barra (solo presentación).
 * Sale de dos cookies legibles por el navegador: `vet_name` (nombre, codificado) y `vet_role`.
 * No es una fuente de autorización: la sesión real es la cookie HttpOnly y la valida el servidor.
 */
export interface SessionLabel {
  name: string;
  role: "Administración" | "Recepción" | "Recepción con catálogo" | null;
}

function cookieValue(cookies: string, name: string): string | null {
  const hit = cookies.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : null;
}

const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const startsWithWord = (name: string, word: string) => plain(name).startsWith(plain(word));

export function readSessionLabel(cookies: string): SessionLabel | null {
  const raw = cookieValue(cookies, "vet_name");
  if (!raw) return null;
  let name: string;
  try {
    name = decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
  if (!name) return null;
  const cookieRole = cookieValue(cookies, "vet_role");
  const role = cookieRole === "admin" ? "Administración" : cookieRole === "user" ? "Recepción" : cookieRole === "mapper" ? "Recepción con catálogo" : null;
  // Cuentas de puesto («Recepción 1»…): el nombre ya dice el rol, no se repite.
  return { name, role: role && startsWithWord(name, role) ? null : role };
}
