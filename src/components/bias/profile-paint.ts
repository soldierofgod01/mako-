// Shared row painting for volume profiles (indicator and drawing).

/** A row's top and height snapped to device pixels, with a gap to the next row so the rows
 *  read as separate bars. Rows too thin to spare a pixel meet exactly instead. */
export function snapRow(ctx: CanvasRenderingContext2D, ya: number, yb: number): { top: number; h: number } {
  const r = Math.abs(ctx.getTransform().d) || 1;
  const size = Math.abs(yb - ya);
  const gap = size > 6 ? 1 : size * r >= 2 ? 1 / r : 0;
  const top = Math.round(Math.min(ya, yb) * r) / r;
  const bottom = Math.round(Math.max(ya, yb) * r) / r;
  return { top, h: Math.max(1 / r, bottom - top - gap) };
}

/** Row opacity: solid inside the value area, faded outside it (the POC has its own line). */
export const rowAlpha = (inVa: boolean) => (inVa ? 1 : 0.35);

/** Gap between the buy and sell parts of a row, skipped when either part is a sliver. */
export const splitGap = (buyW: number, sellW: number) => (buyW > 4 && sellW > 4 ? 1 : 0);
