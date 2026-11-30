"use client";
import { useEffect, useRef, useState } from "react";
import {
  Angle, ArrowFatDown, ArrowFatLeft, ArrowFatLinesRight, ArrowFatRight, ArrowFatUp, ArrowLineRight, ArrowRight, ArrowsHorizontal, ArrowUpRight,
  CaretRight, ChartBarHorizontal, ChatTeardropText, Circle, Crosshair, Cursor, Eye, EyeSlash, Flag, Highlighter, Info, LineSegment,
  LineVertical, Lock, LockOpen, Magnet, Minus, Note, PaintBrush, PencilSimpleLine, Polygon, Rectangle, Ruler, Signpost,
  Tag, TextT, Trash, TrendDown, TrendUp, Triangle,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { KINDS, TEXT_PX, type DrawingController, type DrawKind, type DrawUiState } from "./drawings";

type Icon = React.ComponentType<{ size?: number }>;

// ─── Hand-drawn icons for tools Phosphor doesn't have ───────────────
const svg = (d: string, extra?: React.ReactNode): Icon => {
  const I = ({ size = 21 }: { size?: number }) => (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
      {extra}
    </svg>
  );
  I.displayName = "DrawIcon";
  return I;
};
const I = {
  channel: svg("M3 13L15 5M5 16L17 8", <path d="M4 14.5L16 6.5" strokeDasharray="1.5 2" strokeWidth={1} />),
  regression: svg("M3 14L17 6M3 11L17 3M3 17L17 9", <circle cx="7" cy="12" r="0.9" fill="currentColor" />),
  flattop: svg("M3 5h14M3 15L17 9"),
  disjoint: svg("M3 6L17 4M3 16L17 11"),
  pitchfork: svg("M3 10L17 10M6 5L17 3M6 15L17 17M6 5L6 15"),
  fib: svg("M3 4h14M3 8h14M3 12h14M3 16h14", <path d="M5 16L15 4" strokeDasharray="1.6 2" strokeWidth={1} />),
  fibext: svg("M3 15L7 7L10 12M11 4h6M11 8h6M11 12h6M11 16h6"),
  fibchannel: svg("M3 12L15 4M4 15L16 7M5 18L17 10"),
  fibtime: svg("M3 3v14M5 3v14M8 3v14M13 3v14"),
  fibfan: svg("M3 17L17 3M3 17L17 8M3 17L17 13"),
  xabcd: svg("M2 14L6 4L10 11L14 6L18 16", <path d="M2 14L10 11M10 11L18 16" strokeDasharray="1.5 2" strokeWidth={1} />),
  abcd: svg("M3 15L8 5L12 11L17 3"),
  hs: svg("M1 14L4 9L6 12L10 4L14 12L16 9L19 14M2 12.5h16", undefined),
  tripattern: svg("M2 4L6 15L10 6L13 13L16 9M2 4L17 9M6 15L17 9"),
  elliott5: svg("M2 16L5 9L7 12L12 3L14 8L18 4"),
  elliott3: svg("M3 4L8 14L11 9L17 17"),
  avwap: svg("M3 15C6 13 8 9 11 9S15 6 17 4", <circle cx="3" cy="15" r="1.3" fill="currentColor" />),
  prange: svg("M5 3h10M5 17h10M10 4v12", <path d="M7.5 6.5L10 4L12.5 6.5" />),
  drange: svg("M3 5v10M17 5v10M4 10h12", <path d="M13.5 7.5L16 10L13.5 12.5" />),
  ellipse: svg("M10 5C14.4 5 18 7.2 18 10S14.4 15 10 15S2 12.8 2 10S5.6 5 10 5Z"),
};

interface ToolDef { id: DrawKind; Icon: Icon }
interface Group { key: string; label: string; sections: { title: string; tools: ToolDef[] }[] }

// Same groups, sections and order as OpenMarket's drawing toolbar.
const GROUPS: Group[] = [
  { key: "lines", label: "Lines", sections: [
    { title: "Lines", tools: [
      { id: "trend", Icon: LineSegment }, { id: "ray", Icon: ArrowUpRight }, { id: "info", Icon: Info }, { id: "extended", Icon: ArrowsHorizontal },
      { id: "angle", Icon: Angle }, { id: "hline", Icon: Minus }, { id: "hray", Icon: ArrowLineRight }, { id: "vline", Icon: LineVertical }, { id: "cross", Icon: Crosshair },
    ] },
    { title: "Channels", tools: [{ id: "channel", Icon: I.channel }, { id: "regression", Icon: I.regression }, { id: "flattop", Icon: I.flattop }, { id: "disjoint", Icon: I.disjoint }] },
    { title: "Pitchforks", tools: [{ id: "pitchfork", Icon: I.pitchfork }] },
  ] },
  { key: "fib", label: "Fibonacci", sections: [
    { title: "Fibonacci", tools: [{ id: "fib", Icon: I.fib }, { id: "fibext", Icon: I.fibext }, { id: "fibchannel", Icon: I.fibchannel }, { id: "fibtime", Icon: I.fibtime }, { id: "fibfan", Icon: I.fibfan }] },
  ] },
  { key: "patterns", label: "Patterns", sections: [
    { title: "Chart patterns", tools: [{ id: "xabcd", Icon: I.xabcd }, { id: "abcd", Icon: I.abcd }, { id: "hs", Icon: I.hs }, { id: "tripattern", Icon: I.tripattern }] },
    { title: "Elliott waves", tools: [{ id: "elliott5", Icon: I.elliott5 }, { id: "elliott3", Icon: I.elliott3 }] },
  ] },
  { key: "forecast", label: "Forecasting & measurement", sections: [
    { title: "Forecasting", tools: [{ id: "long", Icon: TrendUp }, { id: "short", Icon: TrendDown }] },
    { title: "Volume-based", tools: [{ id: "avwap", Icon: I.avwap }, { id: "frvp", Icon: ChartBarHorizontal }] },
    { title: "Ranges", tools: [{ id: "prange", Icon: I.prange }, { id: "drange", Icon: I.drange }, { id: "measure", Icon: Ruler }] },
  ] },
  { key: "brush", label: "Brushes", sections: [{ title: "", tools: [{ id: "brush", Icon: PaintBrush }, { id: "highlighter", Icon: Highlighter }] }] },
  { key: "shapes", label: "Shapes", sections: [
    { title: "Shapes", tools: [{ id: "rect", Icon: Rectangle }, { id: "ellipse", Icon: I.ellipse }, { id: "circle", Icon: Circle }, { id: "triangle", Icon: Triangle }] },
    { title: "Curves", tools: [{ id: "polyline", Icon: Polygon }] },
  ] },
  { key: "arrows", label: "Arrows", sections: [
    { title: "Arrows", tools: [
      { id: "arrowmarker", Icon: ArrowFatLinesRight }, { id: "arrow", Icon: ArrowRight }, { id: "markleft", Icon: ArrowFatLeft }, { id: "markright", Icon: ArrowFatRight },
      { id: "markup", Icon: ArrowFatUp }, { id: "markdown", Icon: ArrowFatDown }, { id: "flag", Icon: Flag },
    ] },
  ] },
  { key: "text", label: "Text & notes", sections: [
    { title: "Text and notes", tools: [{ id: "text", Icon: TextT }, { id: "note", Icon: Note }, { id: "callout", Icon: ChatTeardropText }] },
    { title: "Labels", tools: [{ id: "pricelabel", Icon: Tag }, { id: "signpost", Icon: Signpost }] },
  ] },
];

/** Hints shown under multi-click tools in the menu. */
const HINT: Partial<Record<DrawKind, string>> = {
  polyline: "Double-click or Enter to finish",
  channel: "3 clicks", flattop: "3 clicks", pitchfork: "3 clicks", fibext: "3 clicks", fibchannel: "3 clicks", triangle: "3 clicks",
  disjoint: "4 clicks", abcd: "4 clicks", tripattern: "4 clicks", elliott3: "4 clicks", xabcd: "5 clicks", elliott5: "6 clicks", hs: "7 clicks",
  brush: "Press and drag", highlighter: "Press and drag",
};

/** Slim vertical drawing toolbar on the chart's left edge. */
export function DrawToolbar({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 2500);
    return () => clearTimeout(t);
  }, [confirmClear]);

  return (
    <div className="w-[50px] shrink-0 h-full border-r border-border flex flex-col items-center gap-1 py-2 select-none overflow-y-auto overflow-x-visible" style={{ scrollbarWidth: "none" }}>
      <Btn on={ui.tool === "cursor"} title="Cursor (Esc)" onClick={() => ctrl?.setTool("cursor")}><Cursor size={21} /></Btn>
      {GROUPS.map((g) => <ToolGroup key={g.key} group={g} ui={ui} ctrl={ctrl} />)}
      <Btn on={ui.tool === "measure"} title="Ruler: measure price, %, bars and time" onClick={() => ctrl?.setTool(ui.tool === "measure" ? "cursor" : "measure")}><Ruler size={21} /></Btn>

      <span className="w-6 h-px bg-border my-1 shrink-0" />

      <Btn on={ui.magnet} title={ui.magnet ? "Magnet on: snaps to candle open/high/low/close" : "Magnet off"} onClick={() => ctrl?.setMagnet(!ui.magnet)}><Magnet size={21} /></Btn>
      <Btn on={ui.keepDrawing} title={ui.keepDrawing ? "Stay in drawing mode: on" : "Stay in drawing mode: off (back to cursor after each drawing)"} onClick={() => ctrl?.setKeepDrawing(!ui.keepDrawing)}><PencilSimpleLine size={21} /></Btn>
      <Btn on={ui.locked} title={ui.locked ? "Drawings locked" : "Lock all drawings"} onClick={() => ctrl?.setLocked(!ui.locked)}>
        {ui.locked ? <Lock size={21} /> : <LockOpen size={21} />}
      </Btn>
      <Btn on={ui.hidden} title={ui.hidden ? "Show drawings" : "Hide drawings"} onClick={() => ctrl?.setHidden(!ui.hidden)}>
        {ui.hidden ? <EyeSlash size={21} /> : <Eye size={21} />}
      </Btn>
      <button
        onClick={() => { if (!ui.count) return; if (confirmClear) { ctrl?.removeAll(); setConfirmClear(false); } else setConfirmClear(true); }}
        title={!ui.count ? "No drawings on this coin" : confirmClear ? "Click again to remove every drawing on this coin" : "Remove all drawings"}
        className={cn("h-9 w-9 shrink-0 rounded-lg flex items-center justify-center transition-colors", confirmClear ? "bg-negative/15 text-negative" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
      >
        <Trash size={21} />
      </button>
    </div>
  );
}

/** A group button: shows the last tool used from the group; the caret (or right-click) opens the full menu. */
function ToolGroup({ group, ui, ctrl }: { group: Group; ui: DrawUiState; ctrl: DrawingController | null }) {
  const all = group.sections.flatMap((s) => s.tools);
  const storeKey = `mako:draw:last:${group.key}`;
  const [last, setLast] = useState<DrawKind>(all[0].id);
  const [menu, setMenu] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem(storeKey) as DrawKind | null;
      // Read after mount (localStorage isn't available during server render).
      if (v && all.some((t) => t.id === v)) setLast(v);
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeKey]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || ref.current?.contains(t)) return;
      setMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [menu]);

  const openMenu = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const est = group.sections.reduce((h, s) => h + (s.title ? 28 : 0) + s.tools.length * 34, 12);
    setMenu((m) => (m ? null : { left: r.right + 6, top: Math.max(8, Math.min(r.top, window.innerHeight - est - 8)) }));
  };
  const choose = (t: DrawKind) => {
    setLast(t);
    try { localStorage.setItem(storeKey, t); } catch { /* ignore */ }
    setMenu(null);
    ctrl?.setTool(t);
  };
  const active = all.find((t) => t.id === ui.tool);
  const shown = active ?? all.find((t) => t.id === last) ?? all[0];
  return (
    <div ref={ref} className="relative shrink-0" onContextMenu={(e) => { e.preventDefault(); openMenu(); }}>
      <Btn on={!!active} title={`${KINDS[shown.id].label} · right-click for all ${group.label.toLowerCase()}`} onClick={() => ctrl?.setTool(active ? "cursor" : shown.id)}><shown.Icon size={21} /></Btn>
      <button
        onClick={openMenu}
        title={`All ${group.label.toLowerCase()}`}
        className={cn("absolute -right-[6px] top-0 h-9 w-[10px] flex items-center justify-center rounded-r-md transition-colors", menu ? "text-txt-primary" : "text-txt-muted hover:text-txt-primary")}
      >
        <CaretRight size={9} weight="bold" />
      </button>
      {menu && (
        <div
          ref={menuRef}
          className="fixed z-[60] w-[248px] max-h-[calc(100vh-16px)] overflow-y-auto rounded-xl border border-border-strong bg-elevated shadow-2xl py-1.5"
          style={{ top: menu.top, left: menu.left }}
        >
          {group.sections.map((s, si) => (
            <div key={si} className={cn(si > 0 && "mt-1 pt-1 border-t border-border")}>
              {s.title && <div className="px-3 pt-1.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-txt-dim">{s.title}</div>}
              {s.tools.map((t) => (
                <button
                  key={t.id}
                  onClick={() => choose(t.id)}
                  className={cn("w-full h-[34px] px-3 flex items-center gap-2.5 text-left transition-colors hover:bg-white/[0.05]", ui.tool === t.id ? "text-txt-primary bg-white/[0.04]" : "text-txt-secondary")}
                >
                  <t.Icon size={18} />
                  <span className="flex-1 min-w-0 text-[12.5px] truncate">{KINDS[t.id].label}</span>
                  {HINT[t.id] && <span className="text-[10.5px] text-txt-dim shrink-0">{HINT[t.id]}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Btn({ on, title, onClick, children }: { on: boolean; title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cn("h-9 w-9 shrink-0 rounded-lg flex items-center justify-center transition-colors", on ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
    >
      {children}
    </button>
  );
}

/** In-place text box for text / note / callout / signpost. Enter saves, Esc keeps the old text. */
export function DrawTextEditor({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const e = ui.editing;
  const [val, setVal] = useState(e?.text ?? "");
  const [forId, setForId] = useState(e?.id ?? null);
  if ((e?.id ?? null) !== forId) { setForId(e?.id ?? null); setVal(e?.text ?? ""); }
  if (!e) return null;
  const kind = ui.selected?.kind;
  const color = kind === "text" ? ui.selected?.style.color ?? "#EDEDEF" : "#EDEDEF";
  const px = TEXT_PX[ui.selected?.opts?.size ?? "m"];
  return (
    <input
      autoFocus
      value={val}
      onChange={(ev) => setVal(ev.target.value)}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") ctrl?.commitText(e.id, val);
        if (ev.key === "Escape") ctrl?.commitText(e.id, e.text);
        ev.stopPropagation();
      }}
      onBlur={() => ctrl?.commitText(e.id, val)}
      placeholder={kind === "text" ? "Type text" : "Type a note"}
      className="absolute z-40 h-[24px] min-w-[120px] px-1.5 -ml-1.5 rounded bg-[#0B0B0D]/95 border border-border-strong outline-none font-medium placeholder:text-txt-dim"
      style={{ left: e.x, top: e.y - 12, color, fontSize: px, width: Math.max(140, val.length * px * 0.6 + 28) }}
    />
  );
}
