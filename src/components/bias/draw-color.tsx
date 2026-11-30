"use client";
// Colour picker modelled on OpenMarket's: saturation/value square, hue and
// opacity sliders, hex + % inputs and a preset grid. Values are #RRGGBB, or
// #RRGGBBAA when the opacity is below 100%.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const PRESETS = [
  "#FFFFFF", "#D9D9DE", "#B8B8BE", "#9B9BA3", "#76767E", "#55555C", "#3A3A40", "#26262B", "#16161A", "#000000",
  "#F23645", "#FF9800", "#F5B841", "#4CAF50", "#1FB880", "#00BCD4", "#60A5FA", "#2962FF", "#A78BFA", "#E91E63",
  "#8F1D27", "#9A5B00", "#8C6A1C", "#2E6B31", "#11704D", "#00707F", "#2F5F94", "#1A3D99", "#5E4A99", "#8C1240",
];

type HSV = { h: number; s: number; v: number };
function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1, 7), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbToHsv(r: number, g: number, b: number): HSV {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: max ? d / max : 0, v: max };
}
function hsvToHex({ h, s, v }: HSV) {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`.toUpperCase();
}
export function splitColor(c: string) {
  const hex = /^#[0-9a-fA-F]{6}/.test(c) ? c.slice(0, 7).toUpperCase() : "#EDEDEF";
  const a = c.length >= 9 ? parseInt(c.slice(7, 9), 16) / 255 : 1;
  return { hex, a };
}
export function joinColor(hex: string, a: number) {
  const aa = Math.round(Math.max(0, Math.min(1, a)) * 255);
  return aa >= 255 ? hex : `${hex}${aa.toString(16).padStart(2, "0").toUpperCase()}`;
}

/** Square swatch that opens the picker. Checkerboard shows through transparent colours. */
export function ColorSwatch({ value, onChange, size = 22, title = "Colour", alpha = true, withHex = false }: { value: string; onChange: (c: string) => void; size?: number; title?: string; alpha?: boolean; withHex?: boolean }) {
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        ref={ref}
        title={title}
        onClick={() => {
          const r = ref.current?.getBoundingClientRect();
          if (!r) return;
          setOpen((o) => (o ? null : { x: Math.min(r.left, window.innerWidth - 252), y: r.bottom + 6 > window.innerHeight - 330 ? Math.max(8, r.top - 326) : r.bottom + 6 }));
        }}
        className="relative shrink-0 rounded-md border border-border-strong overflow-hidden"
        style={{ width: size, height: size, backgroundImage: "repeating-conic-gradient(#3a3a40 0% 25%, #1c1c20 0% 50%)", backgroundSize: "8px 8px" }}
      >
        <span className="absolute inset-0" style={{ background: value }} />
      </button>
      {withHex && (
        <button onClick={() => ref.current?.click()} className="flex items-center gap-1.5 text-[12.5px] ds-num">
          <span className="font-semibold text-white">{splitColor(value).hex.slice(1)}</span>
          <span className="text-[#8E8E96]">{Math.round(splitColor(value).a * 100)}%</span>
        </button>
      )}
      {open && createPortal(<ColorPicker value={value} onChange={onChange} at={open} onClose={() => setOpen(null)} alpha={alpha} anchor={ref} />, document.body)}
    </span>
  );
}

function ColorPicker({ value, onChange, at, onClose, alpha, anchor }: { value: string; onChange: (c: string) => void; at: { x: number; y: number }; onClose: () => void; alpha: boolean; anchor: React.RefObject<HTMLButtonElement | null> }) {
  const init = splitColor(value);
  const [hsv, setHsv] = useState<HSV>(() => { const { r, g, b } = hexToRgb(init.hex); return rgbToHsv(r, g, b); });
  const [a, setA] = useState(init.a);
  const [hexTxt, setHexTxt] = useState(init.hex.slice(1));
  const box = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const down = (e: MouseEvent) => { const t = e.target as Node; if (root.current?.contains(t) || anchor.current?.contains(t)) return; onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    document.addEventListener("mousedown", down, true);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("mousedown", down, true); document.removeEventListener("keydown", key, true); };
  }, [onClose, anchor]);

  const emit = (h: HSV, al: number) => { const hex = hsvToHex(h); setHexTxt(hex.slice(1)); onChange(joinColor(hex, alpha ? al : 1)); };
  const drag = (e: React.PointerEvent, fn: (fx: number, fy: number) => void) => {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const at_ = (ev: PointerEvent | React.PointerEvent) => { const r = el.getBoundingClientRect(); fn(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))); };
    at_(e);
    const move = (ev: PointerEvent) => at_(ev);
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  };
  const pure = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  const cur = hsvToHex(hsv);
  return (
    <div
      ref={root}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-[80] w-[240px] rounded-xl border border-white/[0.1] bg-[#1A1A1E] shadow-2xl p-2.5 select-none"
      style={{ left: at.x, top: at.y }}
    >
      <div
        ref={box}
        onPointerDown={(e) => drag(e, (fx, fy) => { const h = { ...hsv, s: fx, v: 1 - fy }; setHsv(h); emit(h, a); })}
        className="relative h-[130px] rounded-lg cursor-crosshair"
        style={{ background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, ${pure})` }}
      >
        <span className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full border-2 border-white shadow" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: cur }} />
      </div>
      <div
        onPointerDown={(e) => drag(e, (fx) => { const h = { ...hsv, h: fx * 359.9 }; setHsv(h); emit(h, a); })}
        className="relative mt-2.5 h-2.5 rounded-full cursor-pointer"
        style={{ background: "linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)" }}
      >
        <span className="absolute top-1/2 w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow" style={{ left: `${(hsv.h / 360) * 100}%`, background: pure }} />
      </div>
      {alpha && (
        <div
          onPointerDown={(e) => drag(e, (fx) => { setA(fx); emit(hsv, fx); })}
          className="relative mt-2.5 h-2.5 rounded-full cursor-pointer"
          style={{ backgroundImage: `linear-gradient(to right, transparent, ${cur}), repeating-conic-gradient(#3a3a40 0% 25%, #1c1c20 0% 50%)`, backgroundSize: "auto, 6px 6px" }}
        >
          <span className="absolute top-1/2 w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow bg-elevated" style={{ left: `${a * 100}%` }} />
        </div>
      )}
      <div className="mt-2.5 flex items-center gap-1.5">
        <div className="flex-1 h-7 px-2 flex items-center gap-1 rounded-md bg-white/[0.04] border border-white/[0.1]">
          <span className="text-[11.5px] text-[#8E8E96]">#</span>
          <input
            value={hexTxt}
            onChange={(e) => {
              const v = e.target.value.replace(/[^0-9a-fA-F]/g, "").slice(0, 6);
              setHexTxt(v);
              if (v.length === 6) { const { r, g, b } = hexToRgb(`#${v}`); const h = rgbToHsv(r, g, b); setHsv(h); onChange(joinColor(`#${v.toUpperCase()}`, alpha ? a : 1)); }
            }}
            onKeyDown={(e) => e.stopPropagation()}
            className="w-full bg-transparent outline-none text-[12px] ds-num text-txt-primary uppercase"
          />
        </div>
        {alpha && (
          <div className="w-[62px] h-7 px-2 flex items-center gap-1 rounded-md bg-white/[0.04] border border-white/[0.1]">
            <input
              value={Math.round(a * 100)}
              onChange={(e) => { const v = Math.min(100, Math.max(0, parseInt(e.target.value || "0", 10))) / 100; setA(v); emit(hsv, v); }}
              onKeyDown={(e) => e.stopPropagation()}
              className="w-full bg-transparent outline-none text-[12px] ds-num text-txt-primary text-right"
            />
            <span className="text-[11.5px] text-[#8E8E96]">%</span>
          </div>
        )}
      </div>
      <div className="mt-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E8E96]">Presets</div>
      <div className="mt-1 grid grid-cols-10 gap-[3px]">
        {PRESETS.map((p) => (
          <button
            key={p}
            onClick={() => { const { r, g, b } = hexToRgb(p); const h = rgbToHsv(r, g, b); setHsv(h); setHexTxt(p.slice(1)); onChange(joinColor(p, alpha ? a : 1)); }}
            className={cn("aspect-square rounded-[4px] border transition-transform hover:scale-110", cur === p ? "border-white" : "border-black/40")}
            style={{ background: p }}
            title={p}
          />
        ))}
      </div>
    </div>
  );
}
