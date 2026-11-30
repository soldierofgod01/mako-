// Chart snapshot: the chart canvas (price + lower panes, axes, drawings and
// order-flow layers) framed with a Mako header and footer, for download,
// clipboard, a shareable link and posting to X.
import type { IChartApi } from "lightweight-charts";

export interface SnapMeta {
  coin: string;
  interval: string;
  last?: { o: number; h: number; l: number; c: number };
  prec: number;
}
export type SnapFn = () => Promise<HTMLCanvasElement>;

const FONT = "Inter, -apple-system, sans-serif";
let logo: HTMLImageElement | null = null;
function loadLogo(): Promise<HTMLImageElement | null> {
  if (logo?.complete) return Promise.resolve(logo);
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => { logo = img; res(img); };
    img.onerror = () => res(null);
    img.src = "/mako-star.png";
  });
}
const frames = (n: number) => new Promise<void>((r) => { const f = (k: number) => (k <= 0 ? r() : requestAnimationFrame(() => f(k - 1))); f(n); });

/** Background colour actually painted behind the (transparent) chart. */
function bgOf(el: HTMLElement | null) {
  for (let e = el; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (c && c !== "transparent" && !/rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(c)) return c;
  }
  return "#0B0B0D";
}

export async function composeSnapshot(chart: IChartApi, el: HTMLElement | null, meta: SnapMeta, beforeShot?: () => void): Promise<HTMLCanvasElement> {
  beforeShot?.();
  await frames(2); // let the chart repaint without selection handles
  const [shot, img] = [chart.takeScreenshot(true, false), await loadLogo()];
  const dpr = shot.width / Math.max(1, chart.chartElement().clientWidth) || window.devicePixelRatio || 1;
  const head = Math.round(52 * dpr), foot = Math.round(34 * dpr), pad = Math.round(16 * dpr);
  const out = document.createElement("canvas");
  out.width = shot.width;
  out.height = shot.height + head + foot;
  const ctx = out.getContext("2d")!;
  ctx.fillStyle = bgOf(el);
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(shot, 0, head);

  // Header: market, timeframe, OHLC and change.
  const px = (n: number) => `${Math.round(n * dpr)}px`;
  ctx.textBaseline = "middle";
  const y = head / 2;
  ctx.font = `600 ${px(15)} ${FONT}`;
  ctx.fillStyle = "#EDEDEF";
  ctx.textAlign = "left";
  const title = `${meta.coin}-PERP`;
  ctx.fillText(title, pad, y);
  let x = pad + ctx.measureText(title).width + 10 * dpr;
  ctx.font = `500 ${px(13)} ${FONT}`;
  ctx.fillStyle = "#8A8A93";
  const sub = `Hyperliquid · ${meta.interval}`;
  ctx.fillText(sub, x, y);
  x += ctx.measureText(sub).width + 16 * dpr;
  if (meta.last) {
    const { o, h, l, c } = meta.last;
    const up = c >= o, tone = up ? "#1FB880" : "#EF4444";
    const f = (v: number) => v.toFixed(meta.prec);
    for (const [k, v] of [["O", o], ["H", h], ["L", l], ["C", c]] as const) {
      ctx.fillStyle = "#8A8A93"; ctx.fillText(k, x, y); x += ctx.measureText(k).width + 4 * dpr;
      ctx.fillStyle = tone; const s = f(v); ctx.fillText(s, x, y); x += ctx.measureText(s).width + 10 * dpr;
    }
    const pct = o ? ((c - o) / o) * 100 : 0;
    ctx.fillStyle = tone;
    ctx.fillText(`${up ? "+" : ""}${f(c - o)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`, x, y);
  }
  ctx.textAlign = "right";
  ctx.fillStyle = "#6B6B74";
  ctx.font = `500 ${px(12)} ${FONT}`;
  ctx.fillText(new Date().toUTCString().replace(" GMT", " UTC").slice(5, 22) + " UTC", out.width - pad, y);
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(0, head - dpr, out.width, dpr);

  // Footer: Mako mark + domain.
  const fy = head + shot.height + foot / 2;
  ctx.fillStyle = "rgba(255,255,255,0.07)";
  ctx.fillRect(0, head + shot.height, out.width, dpr);
  ctx.textAlign = "left";
  let fx = pad;
  if (img) { const s = 16 * dpr; ctx.drawImage(img, fx, fy - s / 2, s, s); fx += s + 7 * dpr; }
  ctx.font = `600 ${px(13)} ${FONT}`;
  ctx.fillStyle = "#EDEDEF";
  ctx.fillText("Mako", fx, fy);
  fx += ctx.measureText("Mako").width + 8 * dpr;
  ctx.font = `500 ${px(12)} ${FONT}`;
  ctx.fillStyle = "#6B6B74";
  ctx.fillText("Every Hyperliquid perp, read for you", fx, fy);
  ctx.textAlign = "right";
  ctx.fillStyle = "#8A8A93";
  ctx.fillText("makoapp.xyz", out.width - pad, fy);
  return out;
}

export function toBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("snapshot failed"))), "image/png"));
}
export function fileName(meta: { coin: string; interval: string }) {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, "0");
  return `mako-${meta.coin}-${meta.interval}-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.png`;
}
/** Link that opens the Terminal on this coin and timeframe. */
export function chartLink(coin: string, interval: string) {
  return `${window.location.origin}/?chart=${encodeURIComponent(coin)}&tf=${encodeURIComponent(interval)}`;
}
