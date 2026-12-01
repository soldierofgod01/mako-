// Chart snapshot, MMT-style: capture what's on screen (chart with its legend,
// optionally the Bias panel beside it), then frame it with a gradient border,
// rounded corners and a small Mako mark. Captures happen once per dialog open;
// framing re-renders instantly as the settings change.
import { toCanvas } from "html-to-image";
import { FONTS_CSS } from "@/lib/fonts";

/** What the chart hands the share dialog. */
export interface SnapApi {
  chart: () => HTMLElement | null;
  /** The chart library's own screenshot (all panes, axes, drawings): fast, no DOM work. */
  shot: () => HTMLCanvasElement | null;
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
/** Overlay pass: everything except the chart canvases (they come from shot()). */
const keepOverlay = (n: HTMLElement) => keep(n) && !(n instanceof HTMLElement && n.dataset?.snapCanvas != null);

/** The page's web fonts, Latin files only, as data URLs (embedding every script's file was ~30s). */
let fontCss: Promise<string> | null = null;
async function latinFontCss(): Promise<string> {
  const css = await (await fetch(FONTS_CSS)).text();
  const pieces = css.split("@font-face");
  const blocks = pieces.slice(1).map((b, i) => ({ b: "@font-face" + b, label: pieces[i] }));
  // Google labels each block with a script comment; keep plain Latin.
  const latin = blocks.filter(({ b, label }) => /\/\*\s*latin\s*\*\//.test(label) || /U\+0000-00FF/.test(b)).map((x) => x.b);
  const files = new Map<string, string>();
  for (const b of latin) {
    const u = b.match(/url\((https:[^)]+)\)/)?.[1];
    if (!u || files.has(u)) continue;
    const blob = await (await fetch(u)).blob();
    files.set(u, await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(blob); }));
  }
  return latin.map((b) => b.replace(/url\((https:[^)]+)\)/, (_, u: string) => `url(${files.get(u) ?? u})`)).join("\n");
}

async function grab(el: HTMLElement, ratio: number, full = false, overlay = false): Promise<HTMLCanvasElement> {
  fontCss ??= latinFontCss().catch(() => "");
  const css = await fontCss;
  return toCanvas(el, {
    pixelRatio: ratio,
    ...(overlay ? {} : { backgroundColor: bgOf(el) }),
    filter: overlay ? keepOverlay : keep,
    // Same Inter the page loads (Latin files only, so it's quick); text measures as on screen.
    ...(css ? { fontEmbedCSS: css } : { skipFonts: true }),
    // A scrolled side panel is captured at its full content height.
    ...(full ? { height: el.scrollHeight, style: { overflow: "visible", maxHeight: "none", height: `${el.scrollHeight}px` } } : {}),
  });
}

export interface Captures { chart: HTMLCanvasElement; bias: HTMLCanvasElement | null; ratio: number; bg: string }
const RATIO = () => Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
/** The chart first (the preview shows as soon as it's ready)… */
export async function capture(api: SnapApi): Promise<Captures> {
  api.prepare();
  await frames(2);
  const chartEl = api.chart();
  if (!chartEl) throw new Error("Chart isn't ready yet");
  const bg = bgOf(chartEl);
  const shot = api.shot();
  // Use the chart's own pixel density when we have its screenshot (no blurry upscaling).
  const ratio = shot ? Math.max(1, shot.width / Math.max(1, chartEl.clientWidth)) : RATIO();
  let chart: HTMLCanvasElement;
  if (shot) {
    // Chart canvas from the library + the legend (DOM) drawn over it.
    const overlay = await grab(chartEl, ratio, false, true);
    chart = document.createElement("canvas");
    chart.width = Math.round(chartEl.clientWidth * ratio);
    chart.height = Math.round(chartEl.clientHeight * ratio);
    const ctx = chart.getContext("2d")!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, chart.width, chart.height);
    const k = chart.width / Math.max(1, shot.width) || 1;
    ctx.drawImage(shot, 0, 0, shot.width * k, shot.height * k);
    ctx.drawImage(overlay, 0, 0, chart.width, chart.height);
  } else chart = await grab(chartEl, ratio);
  return { chart, bias: null, ratio, bg };
}
/** …then the Bias panel in the background, for "Chart + Bias". Only whole Evidence rows that fit
 *  within the chart's height are kept (no row cut in half); if none fit, the Evidence panel is left out. */
export async function captureBias(api: SnapApi, ratio: number): Promise<HTMLCanvasElement | null> {
  const el = api.bias();
  const chartEl = api.chart();
  if (!el || !chartEl) return null;
  const limit = chartEl.clientHeight;
  const top = el.getBoundingClientRect().top;
  const hidden: HTMLElement[] = [];
  const hide = (n: HTMLElement) => { n.style.setProperty("display", "none"); hidden.push(n); };
  try {
    const rows = [...el.querySelectorAll<HTMLElement>("[data-snap-row]")];
    const cut = rows.findIndex((r) => r.getBoundingClientRect().bottom - top > limit);
    if (cut >= 0) rows.slice(cut).forEach(hide);
    if (el.scrollHeight > limit + 1) el.querySelectorAll<HTMLElement>("[data-snap-group]").forEach(hide);
    return await grab(el, ratio, true);
  } catch {
    return null;
  } finally {
    for (const n of hidden) n.style.removeProperty("display");
  }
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
  // The Bias column never makes the image taller than the chart (it's captured to fit).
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
    ctx.restore();
  } else ctx.drawImage(cap.chart, b, b);

  // Mako mark: bottom-left of the chart, above the time axis, on a dark pill so it reads over
  // candles and volume bars. Sized in CSS px × pixel density so it's the same on every screen.
  const img = await loadLogo();
  const font = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const logoS = 24 * k, padX = 10 * k, gap1 = 8 * k, gap2 = 9 * k, pillH = 36 * k;
  ctx.font = `700 ${15 * k}px ${font}`;
  const wName = ctx.measureText("Mako").width;
  ctx.font = `600 ${13 * k}px ${font}`;
  const wUrl = ctx.measureText("makoapp.xyz").width;
  const pillW = padX + (img ? logoS + gap1 : 0) + wName + gap2 + 1 * k + gap2 + wUrl + padX;
  const px0 = b + 12 * k, py0 = b + ch - 30 * k - 12 * k - pillH;
  ctx.fillStyle = "rgba(9,9,11,0.82)";
  roundRect(ctx, px0, py0, pillW, pillH, pillH / 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = Math.max(1, k);
  ctx.stroke();
  const cy = py0 + pillH / 2;
  let x = px0 + padX;
  if (img) {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, x, cy - logoS / 2, logoS, logoS);
    x += logoS + gap1;
  }
  ctx.textBaseline = "middle";
  ctx.font = `700 ${15 * k}px ${font}`;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillText("Mako", x, cy + 0.5 * k);
  x += wName + gap2;
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  ctx.fillRect(x, cy - 7 * k, Math.max(1, k), 14 * k);
  x += 1 * k + gap2;
  ctx.font = `600 ${13 * k}px ${font}`;
  ctx.fillStyle = "#C8C8CE";
  ctx.fillText("makoapp.xyz", x, cy + 0.5 * k);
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
