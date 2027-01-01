// Shared row painting for volume profiles (indicator and drawing).

/** A row's top and height snapped to device pixels, with a gap to the next row so the rows
 *  read as separate bars. Rows too thin to spare a pixel meet exactly instead. */
export function snapRow(ctx: CanvasRenderingContext2D, ya: number, yb: number): { top: number; h: number } {
  const r = Math.abs(ctx.getTransform().d) || 1;
  const size = Math.abs(yb - ya);
  const gap = size > 6 ? 1 : size * r >= 3 ? 1 / r : 0;
  const top = Math.round(Math.min(ya, yb) * r) / r;
  const bottom = Math.round(Math.max(ya, yb) * r) / r;
  return { top, h: Math.max(1 / r, bottom - top - gap) };
}

/** Row opacity: solid inside the value area, faded outside it (the POC has its own line). */
export const rowAlpha = (inVa: boolean) => (inVa ? 1 : 0.35);

/** Gap between the buy and sell parts of a row, skipped when either part is a sliver. */
export const splitGap = (buyW: number, sellW: number) => (buyW > 4 && sellW > 4 ? 1 : 0);

interface Row { lo: number; hi: number; vol: number; buy: number; sell: number }
/** Merge neighbouring rows until each is at least `minPx` tall, so a short pane shows fewer solid
 *  rows instead of hairlines that are half gap. Totals are kept. */
export function mergeRows<T extends Row>(bins: T[], rowPx: number, minPx = 4): Row[] {
  const n = rowPx > 0 ? Math.ceil(minPx / rowPx - 0.05) : 1;
  if (n <= 1) return bins;
  const out: Row[] = [];
  for (let i = 0; i < bins.length; i += n) {
    const g = bins.slice(i, i + n);
    out.push({
      lo: Math.min(...g.map((b) => b.lo)), hi: Math.max(...g.map((b) => b.hi)),
      vol: g.reduce((a, b) => a + b.vol, 0), buy: g.reduce((a, b) => a + b.buy, 0), sell: g.reduce((a, b) => a + b.sell, 0),
    });
  }
  return out;
}
