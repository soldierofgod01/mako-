/**
 * `from=<ms>` on the history routes. Missing → the route's default. Anything that
 * isn't a plain timestamp → null (the route answers 400). Never later than now, so
 * a client clock that runs ahead still works and can't create odd cache entries.
 */
export function readFrom(raw: string | null, fallback: number, now: number): number | null {
  if (raw === null) return fallback;
  if (!/^\d{1,15}$/.test(raw)) return null;
  return Math.min(Number(raw), now);
}
