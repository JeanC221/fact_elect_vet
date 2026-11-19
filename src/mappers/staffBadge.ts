/** EM2: chapa de iniciales de quien emitió/anuló. Puro; el color sale del nombre (P-EM1), nunca del estado fiscal. */

export interface StaffTone {
  bg: string;
  text: string;
  border: string;
}

/** 6 tonos fríos y apagados (mockup 22-emisor.html); ninguno repite verde/ámbar/rojo de estado ni el azul de acción. */
export const STAFF_TONES: readonly StaffTone[] = [
  { bg: "#E3E8FB", text: "#2B3A8C", border: "#BCC7F2" }, // índigo
  { bg: "#DDF0EE", text: "#12625B", border: "#B2DAD6" }, // verde azulado
  { bg: "#EBE4F7", text: "#52358F", border: "#D0C3EB" }, // violeta
  { bg: "#DEEEF8", text: "#165A85", border: "#B5D6EC" }, // cielo
  { bg: "#E6E9EE", text: "#3B4757", border: "#C9CFD8" }, // pizarra
  { bg: "#F4E1EC", text: "#8A2D63", border: "#E6BBD3" }, // malva
];

export interface StaffBadge {
  initials: string;
  /** Índice en `STAFF_TONES`. */
  tone: number;
}

/** Sin tildes, minúsculas, espacios colapsados: mismo nombre ⇒ mismo tono. */
function normalizeName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

/** FNV-1a de 32 bits: estable entre sesiones y equipos. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** `null` si no hay nombre o ninguna palabra empieza por letra/número: nunca una chapa vacía ni inventada. */
export function staffBadge(name: string | null | undefined): StaffBadge | null {
  if (!name) return null;
  const initials = name
    .normalize("NFC")
    .split(/\s+/)
    .map((word) => Array.from(word)[0] ?? "")
    .filter((ch) => /[\p{L}\p{N}]/u.test(ch))
    .slice(0, 2)
    .map((ch) => ch.toLocaleUpperCase("es"))
    .join("");
  if (!initials) return null;
  return { initials, tone: hash(normalizeName(name)) % STAFF_TONES.length };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Contraste WCAG entre dos colores `#RRGGBB`. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
