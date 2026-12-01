// Chart snapshot, MMT-style: capture what's on screen (chart with its legend,
// optionally the Bias panel beside it), then frame it with a gradient border,
// rounded corners and a small Mako mark. Captures happen once per dialog open;
// framing re-renders instantly as the settings change.
import { toCanvas } from "html-to-image";

/** What the chart hands the share dialog. */
export interface SnapApi {
  chart: () => HTMLElement | null;
  bias: () => HTMLElement | null;
  /** Deselect drawings and clear the crosshair so the capture is clean. */
  prepare: () => void;
}
export type SnapArea = "chart" | "chart+bias";
export interface SnapStyle { area: SnapArea; border: number; radius: number; c1: string; c2: string; frame: boolean }
export const SNAP_DEFAULT: SnapStyle = { area: "chart", border: 24, radius: 12, c1: "#3A3A42", c2: "#B8B8C0", frame: true };
export const SNAP_PRESETS: { name: string; c1: string; c2: string }[] = [
  { name: "Silver", c1: "#3A3A42", c2: "#B8B8C0" },
  { name: "Mint", c1: "#0E3B2C", c2: "#33FFA3" },
  { name: "Ocean", c1: "#2445FF", c2: "#38BDF8" },
  { name: "Dusk", c1: "#4256FF", c2: "#F22E7A" },
  { name: "Ember", c1: "#FF5A1F", c2: "#F5B841" },
];
const KEY = "mako:snap:v1";
export function loadSnapStyle(): SnapStyle {
  try { return { ...SNAP_DEFAULT, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<SnapStyle>) }; } catch { return SNAP_DEFAULT; }
}
export function saveSnapStyle(s: SnapStyle) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }

/** Wait n frames for the chart to repaint; a background tab doesn't run animation frames, so a timer backs it up. */
const frames = (n: number) => new Promise<void>((r) => {
  let done = false;
  const finish = () => { if (!done) { done = true; r(); } };
  const f = (k: number) => (k <= 0 ? finish() : requestAnimationFrame(() => f(k - 1)));
  f(n);
  setTimeout(finish, 120);
});
let fontCss: Promise<string> | null = null;
let logo: Promise<HTMLImageElement | null> | null = null;
function loadLogo() {
  logo ??= new Promise((res) => { const img = new Image(); img.onload = () => res(img); img.onerror = () => res(null); img.src = "/mako-star.png"; });
  return logo;
}

/** Background actually painted behind a (transparent) element. */
function bgOf(el: HTMLElement) {
  for (let e: HTMLElement | null = el; e; e = e.parentElement) {
    const c = getComputedStyle(e).backgroundColor;
    if (c && c !== "transparent" && !/rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(c)) return c;
  }
  return "#0B0B0E";
}
const keep = (n: HTMLElement) => !(n instanceof HTMLElement && n.dataset?.snapSkip != null);

/** Inter, Latin set only, embedded once. Embedding every Google font file (both families,
 *  every weight and script) made a capture take ~30s. */
async function interCss(): Promise<string> {
  const url = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";
  const css = await (await fetch(url)).text();
  const blocks = css.split("@font-face").slice(1).map((b) => "@font-face" + b);
  // Google labels each block with a script comment; keep the plain Latin ones.
  const latin = blocks.filter((b, i) => /\/\*\s*latin\s*\*\//.test(css.split("@font-face")[i]) || /U\+0000-00FF/.test(b));
  const files = new Map<string, string>();
  for (const b of latin) {
    const m = b.match(/url\((https:[^)]+)\)/);
    if (!m || files.has(m[1])) continue;
    const blob = await (await fetch(m[1])).blob();
    files.set(m[1], await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(blob); }));
  }
  return latin.map((b) => b.replace(/url\((https:[^)]+)\)/, (_, u: string) => `url(${files.get(u) ?? u})`)).join("\n");
}

async function grab(el: HTMLElement, ratio: number, full = false): Promise<HTMLCanvasElement> {
  fontCss ??= interCss().catch(() => "");
  const css = await fontCss;
  return toCanvas(el, {
    pixelRatio: ratio,
    backgroundColor: bgOf(el),
    filter: keep,
    ...(css ? { fontEmbedCSS: css } : { skipFonts: true }),
    // A scrolled side panel is captured at its full content height.
    ...(full ? { height: el.scrollHeight, style: { overflow: "visible", maxHeight: "none", height: `${el.scrollHeight}px` } } : {}),
  });
}

export interface Captures { chart: HTMLCanvasElement; bias: HTMLCanvasElement | null; ratio: number; bg: string }
export async function capture(api: SnapApi): Promise<Captures> {
  api.prepare();
  await frames(2);
  const chartEl = api.chart();
  if (!chartEl) throw new Error("Chart isn't ready yet");
  const ratio = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
  const biasEl = api.bias();
  const chart = await grab(chartEl, ratio);
  const bias = biasEl ? await grab(biasEl, ratio, true).catch(() => null) : null;
  return { chart, bias, ratio, bg: bgOf(chartEl) };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Frame the captures: gradient border, rounded corners, Mako mark bottom-left of the chart. */
export async function compose(cap: Captures, st: SnapStyle): Promise<HTMLCanvasElement> {
  const k = cap.ratio;
  const gap = Math.round(8 * k);
  const bias = st.area === "chart+bias" ? cap.bias : null;
  const cw = cap.chart.width, ch = cap.chart.height;
  // The Bias column is cropped to the chart's height (never makes the image taller).
  const bw = bias ? bias.width : 0, bh = bias ? Math.min(bias.height, ch) : 0;
  const innerW = cw + (bias ? gap + bw : 0);
  const innerH = ch;
  const b = st.frame ? Math.round(st.border * k) : 0;
  const r = st.frame ? Math.round(st.radius * k) : 0;
  const out = document.createElement("canvas");
  out.width = innerW + b * 2;
  out.height = innerH + b * 2;
  const ctx = out.getContext("2d")!;

  if (st.frame && b > 0) {
    const g = ctx.createLinearGradient(0, 0, out.width, out.height);
    g.addColorStop(0, st.c1);
    g.addColorStop(1, st.c2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  // Inner surface (rounded), then the chart, then the Bias panel beside it.
  ctx.save();
  roundRect(ctx, b, b, innerW, innerH, r);
  ctx.clip();
  ctx.fillStyle = bias ? "#050507" : cap.bg;
  ctx.fillRect(b, b, innerW, innerH);
  if (bias) {
    ctx.save(); roundRect(ctx, b, b, cw, ch, r * 0.6); ctx.clip(); ctx.drawImage(cap.chart, b, b); ctx.restore();
    const bx = b + cw + gap;
    ctx.save(); roundRect(ctx, bx, b, bw, bh, r * 0.6); ctx.clip();
    ctx.drawImage(bias, 0, 0, bw, bh, bx, b, bw, bh);
    if (bias.height > ch) {
      // Fade out where the panel is cut off.
      const fh = Math.round(90 * k), fade = ctx.createLinearGradient(0, b + bh - fh, 0, b + bh);
      fade.addColorStop(0, "rgba(5,5,7,0)");
      fade.addColorStop(1, "rgba(5,5,7,1)");
      ctx.fillStyle = fade;
      ctx.fillRect(bx, b + bh - fh, bw, fh);
    }
    ctx.restore();
  } else ctx.drawImage(cap.chart, b, b);

  // Mako mark: bottom-left of the chart, above the time axis.
  const img = await loadLogo();
  const s = 16 * k, x = b + 12 * k, y = b + ch - 30 * k - 14 * k;
  ctx.globalAlpha = 0.92;
  if (img) ctx.drawImage(img, x, y - s / 2, s, s);
  ctx.font = `600 ${Math.round(12.5 * k)}px Inter, -apple-system, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#D4D4D8";
  ctx.fillText("makoapp.xyz", x + (img ? s + 7 * k : 0), y);
  ctx.globalAlpha = 1;
  ctx.restore();
  return out;
}

export function toBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((bl) => (bl ? res(bl) : rej(new Error("snapshot failed"))), "image/png"));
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
