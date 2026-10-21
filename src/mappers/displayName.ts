/**
 * Provet delivers many names in capitals («CANDELARIA FIGUEROA MARTINEZ»). For reading in the queue they are shown in
 * title case; ONLY a name with no lowercase letter is touched, so one already typed with care stays as typed. Display
 * only: the value sent to Siigo and the search keep the original text.
 */
const SMALL_WORDS = new Set(["de", "del", "la", "las", "los", "y", "e", "van", "von", "da", "do"]);
const KEEP_UPPER = new Set(["sas", "s.a.s", "s.a.s.", "sa", "s.a", "s.a.", "ltda", "ltda.", "eu", "e.u", "e.u.", "ips", "eps", "esp", "ii", "iii", "iv"]);

export function displayName(raw: string): string {
  const text = (raw ?? "").trim();
  if (text === "" || /\p{Ll}/u.test(text)) return text;
  return text
    .split(/(\s+)/)
    .map((part, index, parts) => {
      if (/^\s*$/.test(part)) return part;
      const lower = part.toLocaleLowerCase("es");
      if (KEEP_UPPER.has(lower)) return part;
      const first = parts.findIndex((p) => !/^\s*$/.test(p)) === index;
      if (!first && SMALL_WORDS.has(lower)) return lower;
      if (/\d/.test(part)) return part;
      return lower.replace(/(^|[-'’.])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase("es"));
    })
    .join("");
}
