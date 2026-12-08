// Shared row painting for volume profiles (indicator and drawing).

/** A row's top and height snapped to device pixels, so neighbouring thin rows
 *  meet exactly instead of leaving faint stripes. Tall rows keep a 1px gap. */
export function snapRow(ctx: CanvasRenderingContext2D, ya: number, yb: number): { top: number; h: number; tall: boolean } {
  const r = Math.abs(ctx.getTransform().d) || 1;
  const tall = Math.abs(yb - ya) > 4;
  const top = Math.round(Math.min(ya, yb) * r) / r;
  const bottom = Math.round(Math.max(ya, yb) * r) / r;
  return { top, h: Math.max(1 / r, bottom - top - (tall ? 1 : 0)), tall };
}

/** Row opacity: point of control, inside the value area, outside it. */
export const rowAlpha = (isPoc: boolean, inVa: boolean) => (isPoc ? 0.56 : inVa ? 0.34 : 0.15);

/** One thin line along the ends of the rows (only worth drawing when rows are fine). */
export function profileEdge(ctx: CanvasRenderingContext2D, pts: { x: number; y: number; h: number }[]) {
  if (pts.length < 2) return;
  const rows = [...pts].sort((a, b) => a.y - b.y);
  ctx.beginPath();
  rows.forEach((p, i) => { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y + p.h); });
  ctx.strokeStyle = "rgba(237,237,239,0.34)";
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.stroke();
}
