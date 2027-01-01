// Shared row painting for volume profiles (indicator and drawing).

/** A row's top and height snapped to device pixels, so neighbouring thin rows
 *  meet exactly instead of leaving faint stripes. Tall rows keep a 1px gap. */
export function snapRow(ctx: CanvasRenderingContext2D, ya: number, yb: number): { top: number; h: number } {
  const r = Math.abs(ctx.getTransform().d) || 1;
  const tall = Math.abs(yb - ya) > 4;
  const top = Math.round(Math.min(ya, yb) * r) / r;
  const bottom = Math.round(Math.max(ya, yb) * r) / r;
  return { top, h: Math.max(1 / r, bottom - top - (tall ? 1 : 0)) };
}

/** Row opacity: point of control, inside the value area, outside it. */
export const rowAlpha = (isPoc: boolean, inVa: boolean) => (isPoc ? 0.9 : inVa ? 0.62 : 0.28);
/** For profiles that sit right on the candles (drawn FRVP, left-side indicator): fainter. */
export const drawnRowAlpha = (isPoc: boolean, inVa: boolean) => (isPoc ? 0.56 : inVa ? 0.34 : 0.15);
