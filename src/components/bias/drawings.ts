// ════════════════════════════════════════════════════════════════
// Chart drawings controller.
//
// One series primitive owns every drawing: it draws them inside the price pane
// (so they pan / zoom with the candles), hit-tests the mouse, and handles
// placing, selecting, dragging and deleting. What each tool looks like and how
// it's grabbed lives in draw-kinds.ts; this file is the generic machinery.
//
// Points are { time (ms), price }, so a drawing stays put across timeframes.
// Each coin keeps its own set in localStorage.
//
// The chart library listens to plain mouse events, so we listen on the chart
// wrapper in the capture phase and stop the event only when it's ours
// (placing, or grabbing a drawing). Everything else still pans the chart.
// ════════════════════════════════════════════════════════════════

import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  PrimitiveHoveredItem,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { Candle } from "@/lib/bias/engine";
import { isLight, uid, HIT, type DrawKind, type DrawOpts, type DrawStyle, type DrawUiState, type Drawing, type FibLevel, type Kit, type Pt, type Scr, type Tool } from "./draw-core";
import { FIB_KEYS, KINDS, POS_DEFAULT_KEY } from "./draw-kinds";

export * from "./draw-core";
export { KINDS, FIB_DEFAULT, FIBEXT_DEFAULT, TEXT_PX, FRVP_DEFAULT, AV_BANDS, avBands, levelColor, posQty, fmtQty } from "./draw-kinds";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];
const KEY = (coin: string) => `mako:drawings:v1:${coin}`;

const DEF_KEY = (kind: DrawKind) => `mako:draw:def:v1:${kind}`;
const TPL_KEY = (kind: DrawKind) => `mako:draw:tpl:v1:${kind}`;
export interface DrawTemplate { name: string; style: DrawStyle; opts?: DrawOpts }
function builtinStyle(kind: DrawKind): DrawStyle { return KINDS[kind].style?.() ?? { color: "#EDEDEF", width: 1.5, dash: false }; }
/** "Use these settings for new ones" — the saved look for new drawings of a kind, if any. */
function savedDefault(kind: DrawKind): { style: DrawStyle; opts?: DrawOpts } | null {
  try {
    const v = JSON.parse(localStorage.getItem(DEF_KEY(kind)) ?? "null") as { style?: DrawStyle; opts?: DrawOpts } | null;
    if (v && v.style && typeof v.style.color === "string") return { style: v.style, opts: v.opts };
  } catch { /* ignore */ }
  return null;
}
function styleFor(kind: DrawKind): DrawStyle { return { ...(savedDefault(kind)?.style ?? builtinStyle(kind)) }; }
function optsFor(kind: DrawKind): DrawOpts | undefined {
  const base = KINDS[kind].opts?.();
  const saved = savedDefault(kind)?.opts;
  return saved ? JSON.parse(JSON.stringify({ ...(base ?? {}), ...saved })) : base;
}
export function loadTemplates(kind: DrawKind): DrawTemplate[] {
  try { const v = JSON.parse(localStorage.getItem(TPL_KEY(kind)) ?? "[]"); return Array.isArray(v) ? v.filter((t) => t && t.name && t.style) : []; } catch { return []; }
}
function saveTemplates(kind: DrawKind, list: DrawTemplate[]) {
  try { if (list.length) localStorage.setItem(TPL_KEY(kind), JSON.stringify(list)); else localStorage.removeItem(TPL_KEY(kind)); } catch { /* ignore */ }
}
export function hasSavedDefault(kind: DrawKind) { return savedDefault(kind) != null; }
function fixedPoints(kind: DrawKind): number | null {
  const p = KINDS[kind].points;
  return typeof p === "number" ? p : p === "one" ? 3 : null;
}
function validDrawing(d: unknown): d is Drawing {
  const x = d as Drawing;
  if (!x || typeof x !== "object" || !(x.kind in KINDS) || !Array.isArray(x.pts) || !x.style) return false;
  const n = fixedPoints(x.kind);
  return n != null ? x.pts.length === n : x.pts.length >= 2;
}
function fmtTime(t: number, iv: number) {
  return new Date(t).toLocaleString([], iv >= 86_400_000
    ? { day: "numeric", month: "short", year: "2-digit" }
    : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

export class DrawingController implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private request: (() => void) | null = null;
  private el: HTMLElement | null = null;

  private drawings: Drawing[] = [];
  private coin = "";
  private dataCoin = "";
  private candles: Candle[] = [];
  private iv = 60_000;
  private cache = new Map<string, { key: string; v: unknown }>();
  /** Recorded buy/sell per bar (top coins), so FRVP rows split by real aggressor flow. */
  flow: Map<number, { buy: number; sell: number }> | undefined;

  private tool: Tool = "cursor";
  private magnet = false;
  private locked = false;
  private hidden = false;
  private keepDrawing = false;
  private selectedId: string | null = null;
  private editing: DrawUiState["editing"] = null;
  private settingsId: string | null = null;

  /** Drawing being placed. Its last point follows the mouse until the next click. */
  private draft: Drawing | null = null;
  private draftDown: Scr | null = null;
  private freehand = false;
  private drag: { id: string; handle: number | null; start: Pt; orig: Pt[]; sx: number; sy: number; moved: boolean } | null = null;

  /** Price formatter (set by the chart so it matches the axis). */
  fmt: (p: number) => string = (p) => p.toFixed(2);
  /** Chart theme colours, for profiles with no colour of their own. */
  theme = { up: "#1FB880", down: "#EF4444" };
  setTheme(t: { up: string; down: string }) { this.theme = t; this.refresh(); }
  onState: (s: DrawUiState) => void = () => {};

  // ── lightweight-charts primitive ────────────────────────────────
  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart;
    this.series = p.series;
    this.request = p.requestUpdate;
  }
  detached() {
    this.chart = null;
    this.series = null;
    this.request = null;
  }
  private refresh() { this.request?.(); }
  private visible() { return !this.hidden && this.dataCoin === this.coin && this.candles.length > 0; }

  private view: IPrimitivePaneView = {
    zOrder: () => "top",
    renderer: () => ({ draw: (t: Target) => { try { this.draw(t); } catch { /* never break the chart */ } } }),
  };
  paneViews() { return this.visible() ? [this.view] : []; }

  /** Second layer under the candles, for the filled body of volume profiles. */
  private underView: IPrimitivePaneView = {
    zOrder: () => "bottom",
    renderer: () => ({ draw: (t: Target) => { try { this.drawUnder(t); } catch { /* never break the chart */ } } }),
  };
  readonly underlay: ISeriesPrimitive<Time> = { paneViews: () => (this.visible() ? [this.underView] : []) };
  private drawUnder(target: Target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const k = this.kit(mediaSize.width, mediaSize.height);
      if (!k) return;
      for (const d of this.all()) {
        const under = KINDS[d.kind].under;
        if (!under) continue;
        const s = d.pts.map((p) => this.scr(p));
        if (s.some((v) => v == null)) continue;
        ctx.save();
        try { under(ctx, k, d, s as Scr[], d.id === this.selectedId || d === this.draft); } catch { /* skip one bad drawing */ }
        ctx.restore();
      }
    });
  }

  /** Drawings shown on this timeframe ("Show on" in settings). */
  private shown(d: Drawing) { const ivs = d.opts?.ivs; return !ivs || ivs.includes(this.iv); }
  private all() { const a = this.drawings.filter((d) => this.shown(d)); return this.draft ? [...a, this.draft] : a; }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    if (!this.visible()) return [];
    const out: ISeriesPrimitiveAxisView[] = [];
    for (const d of this.all()) {
      const selected = d.id === this.selectedId;
      for (const p of KINDS[d.kind].axis?.(d, selected, this.kit(0, 0)) ?? []) {
        out.push({
          coordinate: () => this.series?.priceToCoordinate(p) ?? -1000,
          text: () => this.fmt(p),
          textColor: () => (isLight(d.style.color) ? "#0B0B0D" : "#FFFFFF"),
          backColor: () => d.style.color,
          visible: () => true,
          tickVisible: () => true,
        });
      }
    }
    return out;
  }
  timeAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    if (!this.visible()) return [];
    const out: ISeriesPrimitiveAxisView[] = [];
    for (const d of this.all()) {
      for (const t of KINDS[d.kind].timeAxis?.(d) ?? []) {
        out.push({
          coordinate: () => this.xOf(t) ?? -1000,
          text: () => fmtTime(t, this.iv),
          textColor: () => (isLight(d.style.color) ? "#0B0B0D" : "#FFFFFF"),
          backColor: () => d.style.color,
          visible: () => true,
          tickVisible: () => true,
        });
      }
    }
    return out;
  }

  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    if (this.tool !== "cursor" || this.locked || !this.visible()) return null;
    const h = this.hit(x, y);
    if (!h) return null;
    return { externalId: h.id, zOrder: "top", cursorStyle: h.handle != null ? "grab" : this.drag ? "grabbing" : "pointer" };
  }

  // ── data from the chart ─────────────────────────────────────────
  setData(coin: string, candles: Candle[], iv: number) {
    const ivChanged = iv !== this.iv;
    this.dataCoin = coin;
    this.candles = candles;
    this.iv = iv;
    if (ivChanged) {
      const sel = this.drawings.find((d) => d.id === this.selectedId);
      if (sel && !this.shown(sel)) this.selectedId = null;
      this.emit();
    }
    this.refresh();
  }

  setCoin(coin: string) {
    if (coin === this.coin) return;
    this.coin = coin;
    this.draft = null;
    this.drag = null;
    this.freehand = false;
    this.selectedId = null;
    this.editing = null;
    this.drawings = [];
    this.cache.clear();
    try {
      const raw = localStorage.getItem(KEY(coin));
      const arr = raw ? (JSON.parse(raw) as unknown[]) : [];
      this.drawings = Array.isArray(arr) ? arr.filter(validDrawing) : [];
    } catch { /* ignore */ }
    this.emit();
    this.refresh();
  }

  private save() {
    try {
      if (this.drawings.length) localStorage.setItem(KEY(this.coin), JSON.stringify(this.drawings));
      else localStorage.removeItem(KEY(this.coin));
    } catch { /* ignore */ }
  }

  private emit() {
    const sel = this.drawings.find((d) => d.id === this.selectedId) ?? null;
    this.onState({
      tool: this.tool, magnet: this.magnet, locked: this.locked, hidden: this.hidden, keepDrawing: this.keepDrawing,
      selected: sel ? (JSON.parse(JSON.stringify(sel)) as Drawing) : null,
      count: this.drawings.length,
      editing: this.editing,
      iv: this.iv,
      settingsFor: sel && this.settingsId === sel.id ? this.settingsId : null,
    });
  }

  // ── toolbar actions ─────────────────────────────────────────────
  setTool(t: Tool) {
    this.tool = t;
    this.draft = null;
    this.freehand = false;
    if (t !== "cursor") this.selectedId = null;
    if (t !== "cursor" && this.hidden) this.hidden = false;
    this.emit();
    this.refresh();
  }
  setMagnet(v: boolean) { this.magnet = v; this.emit(); }
  setKeepDrawing(v: boolean) { this.keepDrawing = v; this.emit(); }
  setLocked(v: boolean) { this.locked = v; if (v) this.selectedId = null; this.emit(); this.refresh(); }
  setHidden(v: boolean) { this.hidden = v; if (v) { this.selectedId = null; this.draft = null; this.tool = "cursor"; } this.emit(); this.refresh(); }
  removeAll() { this.drawings = []; this.selectedId = null; this.save(); this.emit(); this.refresh(); }
  deleteSelected() {
    if (!this.selectedId) return;
    this.drawings = this.drawings.filter((d) => d.id !== this.selectedId);
    this.selectedId = null;
    this.save(); this.emit(); this.refresh();
  }
  styleSelected(patch: Partial<DrawStyle>) {
    const d = this.drawings.find((x) => x.id === this.selectedId);
    if (!d) return;
    d.style = { ...d.style, ...patch };
    this.save(); this.emit(); this.refresh();
  }
  optsSelected(patch: Partial<DrawOpts>) {
    const d = this.drawings.find((x) => x.id === this.selectedId);
    if (!d) return;
    d.opts = { ...(d.opts ?? KINDS[d.kind].opts?.() ?? {}), ...patch };
    this.cache.delete(d.id);
    this.save(); this.emit(); this.refresh();
  }
  private sel() { return this.drawings.find((x) => x.id === this.selectedId); }
  private changed(d: Drawing) { this.cache.delete(d.id); this.save(); this.emit(); this.refresh(); }
  /** Edit one point (Position section in settings). */
  setPoint(i: number, pt: Partial<Pt>) {
    const d = this.sel();
    if (!d || !d.pts[i]) return;
    d.pts[i] = { t: pt.t ?? d.pts[i].t, p: pt.p ?? d.pts[i].p };
    this.changed(d);
  }
  /** Replace all points at once (long/short entry / target / stop edits keep their shape rules). */
  setPoints(pts: Pt[]) { const d = this.sel(); if (!d || pts.length !== d.pts.length) return; d.pts = pts.map((p) => ({ ...p })); this.changed(d); }
  setTextSelected(v: string) { const d = this.sel(); if (!d) return; d.text = v || (KINDS[d.kind].textual ? "" : undefined); this.changed(d); }
  toggleLockSelected() { const d = this.sel(); if (!d) return; d.locked = !d.locked || undefined; this.changed(d); }
  cloneSelected() {
    const d = this.sel();
    if (!d) return;
    const c = JSON.parse(JSON.stringify(d)) as Drawing;
    c.id = uid();
    // Nudge the copy a few bars right so it doesn't sit exactly on the original.
    c.pts = c.pts.map((p) => ({ t: p.t + 3 * this.iv, p: p.p }));
    delete c.locked;
    this.drawings.push(c);
    this.selectedId = c.id;
    this.changed(c);
  }
  orderSelected(front: boolean) {
    const d = this.sel();
    if (!d) return;
    this.drawings = this.drawings.filter((x) => x !== d);
    if (front) this.drawings.push(d); else this.drawings.unshift(d);
    this.changed(d);
  }
  /** Back to the tool's original look and options (points and text stay). */
  resetSelected() {
    const d = this.sel();
    if (!d) return;
    d.style = builtinStyle(d.kind);
    d.opts = KINDS[d.kind].opts?.();
    this.changed(d);
  }
  applyTemplate(t: { style: DrawStyle; opts?: DrawOpts }) {
    const d = this.sel();
    if (!d) return;
    d.style = { ...t.style };
    d.opts = t.opts ? JSON.parse(JSON.stringify({ ...(d.opts ?? {}), ...t.opts })) : d.opts;
    this.changed(d);
  }
  /** Look + options without anything tied to this one drawing's place (visibility kept). */
  private lookOf(d: Drawing): { style: DrawStyle; opts?: DrawOpts } {
    return { style: { ...d.style }, opts: d.opts ? JSON.parse(JSON.stringify(d.opts)) : undefined };
  }
  saveTemplate(name: string) {
    const d = this.sel();
    if (!d || !name.trim()) return;
    const list = loadTemplates(d.kind).filter((t) => t.name !== name.trim());
    saveTemplates(d.kind, [...list, { name: name.trim(), ...this.lookOf(d) }]);
    this.emit();
  }
  deleteTemplate(kind: DrawKind, name: string) { saveTemplates(kind, loadTemplates(kind).filter((t) => t.name !== name)); this.emit(); }
  /** "Use these settings for new ones". */
  saveAsDefault() {
    const d = this.sel();
    if (!d) return;
    try { localStorage.setItem(DEF_KEY(d.kind), JSON.stringify(this.lookOf(d))); } catch { /* ignore */ }
    this.emit();
  }
  /** "Reset to original settings" for new drawings of this kind. */
  clearDefault(kind: DrawKind) {
    try { localStorage.removeItem(DEF_KEY(kind)); for (const k of Object.values(FIB_KEYS)) if ((FIB_KEYS as Record<string, string>)[kind] === k) localStorage.removeItem(k); } catch { /* ignore */ }
    this.emit();
  }
  /** Deselect (used before taking a snapshot so handles don't show). */
  /** Open (id) or close (null) a drawing's settings panel. */
  setSettingsFor(id: string | null) { this.settingsId = id; this.emit(); }
  deselect() { this.settingsId = null; if (this.selectedId || this.editing) { this.selectedId = null; this.editing = null; this.emit(); this.refresh(); } }

  /** New drawings of this fib kind start with these levels. */
  saveLevelsDefault(kind: DrawKind, levels: FibLevel[]) {
    const key = (FIB_KEYS as Record<string, string>)[kind];
    if (key) try { localStorage.setItem(key, JSON.stringify(levels)); } catch { /* ignore */ }
  }
  /** New long/short positions start with this account size and risk. */
  savePosDefault(account: number | undefined, riskPct: number) {
    try { localStorage.setItem(POS_DEFAULT_KEY, JSON.stringify({ account, riskPct })); } catch { /* ignore */ }
  }
  editSelectedText() {
    const d = this.drawings.find((x) => x.id === this.selectedId);
    if (!d || !KINDS[d.kind].textual) return;
    const at = this.editPos(d);
    if (!at) return;
    this.editing = { id: d.id, x: at.x, y: at.y, text: d.text ?? "" };
    this.emit();
  }
  commitText(id: string, value: string) {
    if (this.editing?.id !== id) return; // already committed (Enter, then blur)
    const d = this.drawings.find((x) => x.id === id);
    this.editing = null;
    if (d) {
      const v = value.trim();
      if (!v && d.kind === "text") { this.drawings = this.drawings.filter((x) => x.id !== id); if (this.selectedId === id) this.selectedId = null; }
      else d.text = v || undefined;
      this.save();
    }
    this.emit(); this.refresh();
  }

  // ── time / price ↔ pixels ───────────────────────────────────────
  private toLogical(t: number): number | null {
    const k = this.candles, n = k.length;
    if (!n) return null;
    if (t <= k[0].t) return (t - k[0].t) / this.iv;
    if (t >= k[n - 1].t) return n - 1 + (t - k[n - 1].t) / this.iv;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (k[m].t <= t) lo = m; else hi = m; }
    return lo + (t - k[lo].t) / (k[hi].t - k[lo].t);
  }
  private fromLogical(l: number): number {
    const k = this.candles, n = k.length;
    if (l <= 0) return k[0].t + l * this.iv;
    if (l >= n - 1) return k[n - 1].t + (l - (n - 1)) * this.iv;
    const i = Math.floor(l);
    return k[i].t + (l - i) * (k[i + 1].t - k[i].t);
  }
  /** x for a fractional bar index. The library returns 0 for non-integer logicals,
   *  so interpolate between the two whole bars either side. */
  private xAt(l: number): number | null {
    if (!this.chart) return null;
    const ts = this.chart.timeScale();
    const i = Math.floor(l), f = l - i;
    const x0 = ts.logicalToCoordinate(i as Logical);
    if (x0 == null) return null;
    if (f < 1e-9) return x0;
    const x1 = ts.logicalToCoordinate((i + 1) as Logical);
    return x1 == null ? x0 : x0 + f * (x1 - x0);
  }
  private xOf(t: number) { const l = this.toLogical(t); return l == null ? null : this.xAt(l); }
  private scr(pt: Pt): Scr | null {
    const x = this.xOf(pt.t), y = this.series?.priceToCoordinate(pt.p);
    return x == null || y == null ? null : { x, y };
  }
  /** Chart pixel → point. Snaps to whole bars (freehand doesn't), and to OHLC with the magnet on. */
  private ptAt(x: number, y: number, snap = true, wholeBars = true): Pt | null {
    if (!this.chart || !this.series || !this.candles.length) return null;
    const l = this.chart.timeScale().coordinateToLogical(x);
    const p = this.series.coordinateToPrice(y);
    if (l == null || p == null) return null;
    const li = wholeBars ? Math.round(l) : l;
    let price = p as number;
    if (snap && this.magnet && wholeBars && li >= 0 && li < this.candles.length) {
      const c = this.candles[li as number];
      let best = price, bestD = Infinity;
      for (const v of [c.o, c.h, c.l, c.c]) {
        const vy = this.series.priceToCoordinate(v);
        if (vy == null) continue;
        const dd = Math.abs(vy - y);
        if (dd < bestD) { bestD = dd; best = v; }
      }
      price = best;
    }
    return { t: this.fromLogical(li), p: price };
  }
  private paneSize() {
    if (!this.chart) return { w: 0, h: 0 };
    return { w: this.chart.timeScale().width(), h: this.chart.panes()[0]?.getHeight() ?? 0 };
  }
  private kit(W: number, H: number): Kit | null {
    if (!this.chart || !this.series) return null;
    const series = this.series;
    return {
      W, H, chart: this.chart, series, candles: this.candles, iv: this.iv, flow: this.flow, fmt: this.fmt, theme: this.theme,
      y: (p) => series.priceToCoordinate(p),
      x: (t) => this.xOf(t),
      logical: (t) => this.toLogical(t),
      timeAt: (l) => this.fromLogical(l),
      priceAt: (y) => { const p = series.coordinateToPrice(y); return p == null ? null : (p as number); },
      cache: this.cache,
    };
  }
  private editPos(d: Drawing): Scr | null {
    const { w, h } = this.paneSize();
    const k = this.kit(w, h);
    const s = d.pts.map((p) => this.scr(p));
    if (!k || s.some((v) => v == null)) return null;
    return KINDS[d.kind].editAt?.(k, d, s as Scr[]) ?? (s[0] as Scr);
  }

  // ── hit testing ─────────────────────────────────────────────────
  private hit(x: number, y: number): { id: string; handle: number | null } | null {
    const { w, h } = this.paneSize();
    const k = this.kit(w, h);
    if (!k) return null;
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      if (!this.shown(d)) continue;
      const s = d.pts.map((p) => this.scr(p));
      if (s.some((v) => v == null)) continue;
      const def = KINDS[d.kind];
      if (d.id === this.selectedId) {
        const hs = def.handles?.(k, d, s as Scr[]) ?? (s as Scr[]);
        for (let j = 0; j < hs.length; j++) if (Math.hypot(x - hs[j].x, y - hs[j].y) <= HIT + 4) return { id: d.id, handle: def.points === "free" ? null : j };
      }
      try { if (def.hit(k, d, s as Scr[], x, y)) return { id: d.id, handle: null }; } catch { /* ignore */ }
    }
    return null;
  }

  // ── mouse / keyboard ────────────────────────────────────────────
  bind(el: HTMLElement) {
    this.el = el;
    el.addEventListener("mousedown", this.onDown, true);
    document.addEventListener("mousemove", this.onMove);
    document.addEventListener("mouseup", this.onUp);
    document.addEventListener("keydown", this.onKey);
  }
  unbind() {
    if (this.el) this.el.removeEventListener("mousedown", this.onDown, true);
    document.removeEventListener("mousemove", this.onMove);
    document.removeEventListener("mouseup", this.onUp);
    document.removeEventListener("keydown", this.onKey);
    this.el = null;
  }
  private local(e: MouseEvent): Scr | null {
    if (!this.el) return null;
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private inPane(s: Scr) { const { w, h } = this.paneSize(); return s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h; }
  private stop(e: Event) { e.preventDefault(); e.stopPropagation(); }

  private onDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    const s = this.local(e);
    if (!s) return;
    if (this.tool !== "cursor") {
      if (!this.inPane(s) || this.dataCoin !== this.coin) return;
      this.stop(e);
      this.placeClick(s, e.detail);
      return;
    }
    if (!this.visible() || this.locked || !this.inPane(s)) return;
    const h = this.hit(s.x, s.y);
    if (!h) {
      this.settingsId = null;
      if (this.selectedId) { this.selectedId = null; this.emit(); this.refresh(); }
      return; // let the chart pan
    }
    this.stop(e);
    const d = this.drawings.find((x) => x.id === h.id)!;
    if (this.settingsId !== h.id) this.settingsId = null; // a different drawing closes the panel
    this.selectedId = h.id;
    // Double-click a drawing = its settings (TradingView / MMT). No drag on the second click.
    if (e.detail >= 2) {
      this.drag = null;
      this.settingsId = h.id;
      this.emit();
      this.refresh();
      return;
    }
    const start = this.ptAt(s.x, s.y, false);
    if (start && !d.locked) this.drag = { id: h.id, handle: h.handle, start, orig: d.pts.map((p) => ({ ...p })), sx: s.x, sy: s.y, moved: false };
    this.emit();
    this.refresh();
  };

  private placeClick(s: Scr, clicks: number) {
    const kind = this.tool as DrawKind;
    const def = KINDS[kind];
    const newDraft = (pts: Pt[]): Drawing => ({ id: uid(), kind, pts, style: styleFor(kind), text: def.textual ? "" : undefined, opts: optsFor(kind) });
    if (def.points === "free") {
      const pt = this.ptAt(s.x, s.y, false, false);
      if (!pt) return;
      this.draft = newDraft([pt]);
      this.freehand = true;
      return;
    }
    const pt = this.ptAt(s.x, s.y);
    if (!pt) return;
    if (def.points === "one") {
      const { w, h } = this.paneSize();
      const k = this.kit(w, h);
      if (!k || !def.create) return;
      this.draft = newDraft(def.create(k, pt, s));
      this.finishDraft();
      return;
    }
    if (!this.draft) {
      if (def.points === 1) { this.draft = newDraft([pt]); this.finishDraft(); return; }
      this.draft = newDraft([pt, { ...pt }]);
      this.draftDown = s;
      this.refresh();
      return;
    }
    // Next click fixes the moving point.
    const pts = this.draft.pts;
    pts[pts.length - 1] = pt;
    if (def.points === "poly") {
      if (clicks >= 2) { pts.pop(); this.finishDraft(); return; } // double-click ends a polyline
      pts.push({ ...pt });
    } else if (pts.length >= (def.points as number)) {
      this.finishDraft();
      return;
    } else pts.push({ ...pt });
    this.refresh();
  }

  private onMove = (e: MouseEvent) => {
    const s = this.local(e);
    if (!s) return;
    if (this.freehand && this.draft) {
      const pts = this.draft.pts;
      const last = this.scr(pts[pts.length - 1]);
      if (!last || Math.hypot(s.x - last.x, s.y - last.y) >= 3) {
        const pt = this.ptAt(s.x, s.y, false, false);
        if (pt) { pts.push(pt); this.refresh(); }
      }
      return;
    }
    if (this.drag) {
      const g = this.drag;
      if (!g.moved && Math.hypot(s.x - g.sx, s.y - g.sy) < 3) return;
      g.moved = true;
      const d = this.drawings.find((x) => x.id === g.id);
      const cur = this.ptAt(s.x, s.y, g.handle != null);
      if (!d || !cur) return;
      if (g.handle != null) {
        const def = KINDS[d.kind];
        const { w, h } = this.paneSize();
        const k = this.kit(w, h);
        if (def.apply && k) def.apply(k, d, g.handle, cur);
        else d.pts[g.handle] = cur;
      } else {
        const l0 = this.toLogical(g.start.t), l1 = this.toLogical(cur.t);
        const dl = l0 != null && l1 != null ? Math.round(l1 - l0) : 0;
        const dp = cur.p - g.start.p;
        d.pts = g.orig.map((p) => { const lp = this.toLogical(p.t); return { t: lp != null ? this.fromLogical(lp + dl) : p.t, p: p.p + dp }; });
      }
      this.cache.delete(d.id);
      this.refresh();
      return;
    }
    if (this.draft && this.draft.pts.length >= 2) {
      const pt = this.ptAt(s.x, s.y);
      if (pt) { this.draft.pts[this.draft.pts.length - 1] = pt; this.refresh(); }
    }
  };

  private onUp = (e: MouseEvent) => {
    if (this.freehand) {
      this.freehand = false;
      if (this.draft && this.draft.pts.length >= 2) this.finishDraft(); else { this.draft = null; this.refresh(); }
      return;
    }
    if (this.drag) {
      if (this.drag.moved) this.save();
      this.drag = null;
      this.refresh();
      return;
    }
    // Press-drag-release fixes the second point in one go; a plain click waits for the next click.
    if (this.draft && this.draftDown) {
      const s = this.local(e);
      if (s && Math.hypot(s.x - this.draftDown.x, s.y - this.draftDown.y) > 5) {
        const def = KINDS[this.draft.kind];
        const pt = this.ptAt(s.x, s.y);
        if (pt) this.draft.pts[this.draft.pts.length - 1] = pt;
        if (def.points === 2) this.finishDraft();
        else if (pt) { this.draft.pts.push({ ...pt }); this.refresh(); }
      }
      this.draftDown = null;
    }
  };

  private onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || this.editing) return;
    const def = this.draft ? KINDS[this.draft.kind] : null;
    if (e.key === "Enter" && this.draft && def?.points === "poly") {
      this.draft.pts.pop();
      this.finishDraft();
    } else if (e.key === "Escape") {
      if (this.draft && def?.points === "poly" && this.draft.pts.length >= 3) { this.draft.pts.pop(); this.finishDraft(); return; }
      if (this.draft || this.tool !== "cursor") { this.draft = null; this.freehand = false; this.tool = "cursor"; this.emit(); this.refresh(); }
      else if (this.selectedId) { this.selectedId = null; this.emit(); this.refresh(); }
    } else if ((e.key === "Delete" || e.key === "Backspace") && this.selectedId) {
      e.preventDefault();
      this.deleteSelected();
    }
  };

  private finishDraft() {
    const d = this.draft;
    this.draft = null;
    this.draftDown = null;
    if (!d) return;
    const def = KINDS[d.kind];
    // Drop zero-size multi-point drawings (stray clicks all on one spot).
    if (typeof def.points === "number" && def.points >= 2 || def.points === "poly" || def.points === "free") {
      const ss = d.pts.map((p) => this.scr(p)).filter(Boolean) as Scr[];
      const span = ss.length ? Math.max(...ss.map((q) => Math.hypot(q.x - ss[0].x, q.y - ss[0].y))) : 0;
      if (span < 4) { this.emit(); this.refresh(); return; }
    }
    if ((def.points === "poly" || def.points === "free") && d.pts.length < 2) { this.emit(); this.refresh(); return; }
    this.drawings.push(d);
    this.selectedId = d.id;
    if (!this.keepDrawing) this.tool = "cursor";
    if (def.textual) {
      const at = this.editPos(d);
      if (at) this.editing = { id: d.id, x: at.x, y: at.y, text: "" };
    } else this.save();
    this.emit();
    this.refresh();
  }

  // ── rendering ───────────────────────────────────────────────────
  private draw(target: Target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const k = this.kit(mediaSize.width, mediaSize.height);
      if (!k) return;
      for (const d of this.all()) {
        if (this.editing?.id === d.id && d.kind === "text") continue; // the text box draws it while typing
        const s = d.pts.map((p) => this.scr(p));
        if (s.some((v) => v == null)) continue;
        const def = KINDS[d.kind];
        const sel = d.id === this.selectedId || d === this.draft;
        ctx.save();
        try { def.draw(ctx, k, d, s as Scr[], sel); } catch { /* one bad drawing never breaks the rest */ }
        ctx.restore();
        if (sel && def.points !== "free" && d.kind !== "text") {
          const hs = d === this.draft ? (s as Scr[]) : def.handles?.(k, d, s as Scr[]) ?? (s as Scr[]);
          const col = d.kind === "long" || d.kind === "short" ? "#EDEDEF" : d.style.color;
          for (const p of hs) this.handle(ctx, p, col);
        }
      }
    });
  }

  private handle(ctx: CanvasRenderingContext2D, p: Scr, color: string) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#0B0B0D";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}
