// From the Command Palette by Holo (@vovalopuh13 on 21st.dev, MIT), with a limit on
// how far apart the letters may be so short searches don't match half the list.

/** Matched letter positions and a score (lower is better), or null. */
export function fuzzy(text: string, q: string): { idx: number[]; score: number } | null {
  if (!q) return { idx: [], score: 0 };
  const t = text.toLowerCase(), s = q.toLowerCase();
  const at = t.indexOf(s);
  if (at >= 0) {
    const wordStart = at === 0 || /[^a-z0-9]/.test(t[at - 1]);
    return { idx: Array.from({ length: s.length }, (_, i) => at + i), score: (wordStart ? 0 : 8) + at * 0.2 };
  }
  if (s.length < 3) return null;
  const idx: number[] = [];
  let j = 0;
  for (let i = 0; i < t.length && j < s.length; i++) if (t[i] === s[j]) { idx.push(i); j++; }
  if (j < s.length) return null;
  const spread = idx[idx.length - 1] - idx[0] + 1;
  if (spread > s.length * 2) return null;
  return { idx, score: 20 + spread };
}
