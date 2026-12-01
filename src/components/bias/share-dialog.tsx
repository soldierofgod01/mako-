"use client";
// Camera button + Screenshot window (modelled on MMT's): live preview, capture
// area, border / corner radius sliders, gradient frame colours, then Download,
// Copy image, Copy link or Post on X. Settings are remembered.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, CopySimple, DownloadSimple, LinkSimple, X, XLogo } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { ColorSwatch } from "./draw-color";
import {
  capture, captureBias, chartLink, compose, fileName, loadSnapStyle, saveSnapStyle, SNAP_PRESETS, toBlob,
  type Captures, type SnapApi, type SnapStyle,
} from "./chart-snapshot";

type ChartSnap = Pick<SnapApi, "chart" | "shot" | "prepare">;

export function ShareButton({ snapRef, biasRef, panelOpen, setSnapWide, coin, interval, label }: {
  snapRef: React.MutableRefObject<ChartSnap | null>;
  biasRef: React.RefObject<HTMLElement | null>;
  panelOpen: boolean;
  setSnapWide: (v: boolean) => void;
  coin: string;
  interval: string;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title="Screenshot: download, copy or share this chart"
        className={cn("h-8 w-8 rounded-lg flex items-center justify-center transition-colors", open ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
      >
        <Camera size={18} />
      </button>
      {open && createPortal(<ScreenshotDialog snapRef={snapRef} biasRef={biasRef} panelOpen={panelOpen} setSnapWide={setSnapWide} coin={coin} interval={interval} label={label} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function ScreenshotDialog({ snapRef, biasRef, panelOpen, setSnapWide, coin, interval, label, onClose }: {
  snapRef: React.MutableRefObject<ChartSnap | null>;
  biasRef: React.RefObject<HTMLElement | null>;
  panelOpen: boolean;
  setSnapWide: (v: boolean) => void;
  coin: string;
  interval: string;
  label: string;
  onClose: () => void;
}) {
  // The capture area follows the Bias panel each time: open → Chart + Bias, closed → Chart.
  const [st, setSt] = useState<SnapStyle>(() => ({ ...loadSnapStyle(), area: panelOpen ? "chart+bias" : "chart" }));
  const [wide, setWide] = useState<HTMLCanvasElement | null>(null);
  const [cap, setCap] = useState<Captures | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const out = useRef<HTMLCanvasElement | null>(null);
  const [biasState, setBiasState] = useState<"loading" | "ready" | "none">("loading");

  // Capture once when the window opens.
  useEffect(() => {
    let dead = false;
    const api = snapRef.current;
    const full = api ? { ...api, bias: () => biasRef.current } : null;
    (full ? capture(full) : Promise.reject(new Error("Chart isn't ready yet")))
      .then(async (c) => {
        if (dead) return;
        setCap(c);
        const b = await captureBias(full!, c.ratio);
        if (dead) return;
        setBiasState(b ? "ready" : "none");
        if (b) setCap((cur) => (cur ? { ...cur, bias: b } : cur));
        // "Chart" with the panel open uses a full-width chart: hide the panel briefly and capture again.
        if (b) {
          setSnapWide(true);
          try {
            await new Promise((r) => setTimeout(r, 260)); // let the chart resize to the freed space
            const w = await capture(full!);
            if (!dead) setWide(w.chart);
          } finally {
            setSnapWide(false);
          }
        }
      })
      .catch((e) => { if (!dead) setErr(e instanceof Error ? e.message : "Couldn't capture the chart"); });
    return () => { dead = true; };
  }, [snapRef, biasRef, setSnapWide]);

  // Re-frame on every settings change.
  useEffect(() => {
    if (!cap) return;
    let dead = false;
    const chartOnly = st.area === "chart" || !cap.bias;
    compose(chartOnly && wide ? { ...cap, chart: wide } : cap, { ...st, area: chartOnly ? "chart" : st.area }).then((c) => {
      if (dead) return;
      out.current = c;
      setUrl(c.toDataURL("image/png"));
    });
    saveSnapStyle(st);
    return () => { dead = true; };
  }, [cap, st, wide]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const flash = useCallback((m: string) => { setNote(m); setTimeout(() => setNote((n) => (n === m ? null : n)), 2400); }, []);
  const blob = () => (out.current ? toBlob(out.current) : Promise.reject(new Error("Still preparing the image")));
  const copyImage = async () => {
    if (!("ClipboardItem" in window) || !navigator.clipboard?.write) throw new Error("This browser can't copy images. Use Download");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob() })]);
  };
  const act = async (what: "download" | "copy" | "link" | "x") => {
    try {
      if (what === "download") {
        const b = await blob();
        const u = URL.createObjectURL(b);
        const a = document.createElement("a");
        a.href = u; a.download = fileName({ coin, interval });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(u), 4000);
        flash("Image downloaded");
      } else if (what === "copy") {
        await copyImage();
        flash("Image copied");
      } else if (what === "link") {
        await navigator.clipboard.writeText(chartLink(coin, interval));
        flash("Link copied");
      } else {
        // X's composer can't take an image from a link, so the image goes on the clipboard to paste in.
        const win = window.open("", "_blank");
        let copied = true;
        try { await copyImage(); } catch { copied = false; }
        const text = `$${coin} ${label} chart on Mako\nmakoapp.xyz`;
        const x = `https://x.com/intent/post?text=${encodeURIComponent(text)}`;
        if (win) win.location.href = x; else window.open(x, "_blank");
        flash(copied ? "Image copied: paste it into your post" : "Couldn't copy the image. Download it and attach it");
      }
    } catch (e) {
      flash(e instanceof Error ? e.message : "Snapshot failed");
    }
  };
  const set = (p: Partial<SnapStyle>) => setSt((s) => ({ ...s, ...p }));

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div onMouseDown={(e) => e.stopPropagation()} className="w-[min(960px,calc(100vw-48px))] max-h-[calc(100vh-48px)] flex flex-col rounded-2xl border border-white/[0.1] bg-[#141417] shadow-[0_24px_64px_rgba(0,0,0,0.6)]">
        <div className="h-14 shrink-0 px-5 flex items-center justify-between">
          <span className="text-[16px] font-semibold text-white">Screenshot</span>
          <button onClick={onClose} title="Close" className="h-8 w-8 rounded-lg flex items-center justify-center text-[#B4B4BA] hover:text-white hover:bg-white/[0.06]"><X size={16} /></button>
        </div>

        <div className="flex-1 min-h-0 px-5">
          <div className="h-[min(480px,calc(100vh-300px))] flex items-center justify-center">
            {err ? <span className="text-[13px] text-[#B4B4BA]">{err}</span>
              // eslint-disable-next-line @next/next/no-img-element -- a local data: URL preview
              : url ? <img src={url} alt="Screenshot preview" className="max-w-full max-h-full object-contain rounded-lg shadow-[0_8px_32px_rgba(0,0,0,0.5)]" />
              : <span className="text-[13px] text-[#8E8E96] animate-pulse">Capturing the chart…</span>}
          </div>
        </div>

        <div className="shrink-0 px-5 pt-4 pb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          <Field label="Capture area">
            <div className="h-9 flex items-center rounded-lg bg-white/[0.04] border border-white/[0.08] p-[2px]">
              {([["chart", "Chart"], ["chart+bias", "Chart + Bias"]] as const).map(([v, l]) => (
                <button
                  key={v}
                  disabled={v === "chart+bias" && biasState !== "ready"}
                  title={v === "chart+bias" && biasState === "none" ? "Open the Bias panel to include it" : undefined}
                  onClick={() => set({ area: v })}
                  className={cn("h-full px-3 rounded-md text-[13px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed", st.area === v ? "bg-white/[0.14] text-white" : "text-[#9B9BA0] hover:text-white")}
                >{v === "chart+bias" && biasState === "loading" && cap ? <span className="animate-pulse">{l}</span> : l}</button>
              ))}
            </div>
          </Field>
          <Field label="Border" value={st.frame ? `${st.border} px` : "Off"} className="w-[170px]">
            <Slider value={st.frame ? st.border : 0} min={0} max={64} onChange={(v) => set({ border: v, frame: v > 0 })} />
          </Field>
          <Field label="Corner radius" value={`${st.radius} px`} className="w-[170px]">
            <Slider value={st.radius} min={0} max={32} onChange={(v) => set({ radius: v })} />
          </Field>
          <Field label="Gradient">
            <div className="flex items-center gap-2">
              <ColorSwatch value={st.c1} onChange={(c) => set({ c1: c.slice(0, 7), frame: true, border: st.border || 24 })} size={34} alpha={false} title="Start colour" />
              <ColorSwatch value={st.c2} onChange={(c) => set({ c2: c.slice(0, 7), frame: true, border: st.border || 24 })} size={34} alpha={false} title="End colour" />
              <span className="w-px h-6 bg-white/[0.08] mx-1" />
              {SNAP_PRESETS.map((p) => (
                <button
                  key={p.name}
                  title={p.name}
                  onClick={() => set({ c1: p.c1, c2: p.c2, frame: true, border: st.border || 24 })}
                  className={cn("w-7 h-7 rounded-full border-2 transition-transform hover:scale-110", st.frame && st.c1 === p.c1 && st.c2 === p.c2 ? "border-white" : "border-transparent")}
                  style={{ background: `linear-gradient(135deg, ${p.c1}, ${p.c2})` }}
                />
              ))}
            </div>
          </Field>
        </div>

        <div className="shrink-0 h-16 px-5 flex items-center gap-2 border-t border-white/[0.07]">
          <span className="text-[12.5px] text-[#B4B4BA] min-w-0 truncate">{note}</span>
          <div className="ml-auto flex items-center gap-2">
            <Btn onClick={() => act("link")} icon={<LinkSimple size={16} />}>Copy link</Btn>
            <Btn onClick={() => act("x")} icon={<XLogo size={16} />} disabled={!url}>Post on X</Btn>
            <Btn onClick={() => act("download")} icon={<DownloadSimple size={16} />} disabled={!url}>Download</Btn>
            <Btn onClick={() => act("copy")} icon={<CopySimple size={16} />} disabled={!url} primary>Copy image</Btn>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, className, children }: { label: string; value?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-[12.5px]">
        <span className="text-[#B4B4BA]">{label}</span>
        {value && <span className="text-white ds-num font-medium">{value}</span>}
      </div>
      {children}
    </div>
  );
}
function Slider({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <input
      type="range" min={min} max={max} value={value}
      onChange={(e) => onChange(+e.target.value)}
      className="snap-slider w-full h-9 cursor-pointer appearance-none bg-transparent"
      style={{ ["--pct" as string]: `${pct}%` }}
    />
  );
}
function Btn({ onClick, icon, children, disabled, primary }: { onClick: () => void; icon: React.ReactNode; children: React.ReactNode; disabled?: boolean; primary?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn("h-9 px-3.5 rounded-lg flex items-center gap-2 text-[13px] font-semibold transition-colors disabled:opacity-40", primary ? "bg-white text-black hover:bg-white/90" : "bg-white/[0.05] border border-white/[0.1] text-white hover:bg-white/[0.1]")}
    >
      {icon}{children}
    </button>
  );
}
