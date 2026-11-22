/**
 * Whether two names are the same third party. Used only by the drawer's informative notice (`customerDifferences`);
 * it never blocks an emission. The document already matches, so a name this close is the same person. Measured
 * 2026-11-22 on 435 real third parties in Siigo: almost every «distinct» name was a typo, a lacking/extra middle name,
 * a nickname in parentheses or a split/glued surname; what stays distinct (another person, another company) is a
 * real hint of a wrong document.
 */

/** Words of a name: no accents or case, no «(nickname)», dots and apostrophes vanish («S.A.S.» = «SAS»), commas and hyphens split. */
export const nameWords = (raw: string): string[] =>
  raw
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[.'’]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

const PARTICLES = new Set(["de", "del", "la", "las", "los", "san", "santa"]);

/** «SAN JUAN» → «sanjuan», «DE LA CRUZ» → «delacruz»: a particle joins the word that follows. */
const glueParticles = (words: string[]): string[] => {
  const out: string[] = [];
  let pending = "";
  for (const w of words) {
    if (PARTICLES.has(w)) pending += w;
    else {
      out.push(pending + w);
      pending = "";
    }
  }
  return pending ? [...out, pending] : out;
};

/** Edit distance (insert, delete, replace). */
function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[b.length];
}

/**
 * Two words that are the same, typos allowed: equal; an initial («D.») and the start of a word; or one slip of the
 * keyboard (4+ letters) or two (5+ letters). 3 letters or fewer: exact.
 */
const sameWord = (a: string, b: string): boolean => {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === 1) return long.startsWith(short);
  if (short.length < 4) return false;
  return editDistance(a, b) <= (long.length >= 5 ? 2 : 1);
};

/** Every word of `small` (at least two of them) matches a different word of `big`. */
const within = (small: string[], big: string[]): boolean => {
  const free = [...big];
  return small.length >= 2 && small.every((w) => {
    const i = free.findIndex((o) => sameWord(w, o));
    if (i >= 0) free.splice(i, 1);
    return i >= 0;
  });
};

const sameWords = (x: string[], y: string[]): boolean => [...x].sort().join(" ") === [...y].sort().join(" ") || within(x, y) || within(y, x);

/** The words as they are, with particles glued to the next word, and without particles: any of the three may agree. */
const variants = (raw: string): string[][] => {
  const w = nameWords(raw);
  return [w, glueParticles(w), w.filter((o) => !PARTICLES.has(o))];
};

export const sameName = (a: string, b: string): boolean => {
  const [x, y] = [variants(a), variants(b)];
  return x.some((v, i) => sameWords(v, y[i]));
};
