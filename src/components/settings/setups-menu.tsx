"use client";
// ════════════════════════════════════════════════════════════════
// Setups menu in the Terminal market bar: switch, save, rename, star,
// assign a 1–9 key, share as a link, delete. Plus the ready-made starters.
// Number keys 1–9 switch setups while the Terminal is open.
// ════════════════════════════════════════════════════════════════
import { useEffect, useRef, useState } from "react";
import { CaretDown, Check, DotsThree, LinkSimple, Stack, Star } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { MAX_SETUPS, STARTER_SETUPS, setupLink, useSetups, type Setup } from "@/lib/prefs/setups";

export function SetupsMenu() {
  const list = useSetups((s) => s.list);
  const activeId = useSetups((s) => s.activeId);
  const apply = useSetups((s) => s.apply);
  const applySlot = useSetups((s) => s.applySlot);
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [withLook, setWithLook] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const active = list.find((s) => s.id === activeId);
  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 1800); };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setNaming(null); } };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  // 1–9 switch setups (not while typing, not with modifiers).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (!/^[1-9]$/.test(e.key)) return;
      const slot = Number(e.key);
      const s = useSetups.getState().list.find((x) => x.slot === slot);
      if (s && applySlot(slot)) flash(`Setup: ${s.name}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [applySlot]);


  const saveNew = () => {
    const s = useSetups.getState().save(naming ?? "", { withLook });
    setNaming(null);
    if (s) flash(`Saved “${s.name}”${s.slot ? ` · key ${s.slot}` : ""}`);
  };

  const mine = [...list].sort((a, b) => Number(b.starred) - Number(a.starred) || (a.slot ?? 99) - (b.slot ?? 99) || a.createdAt - b.createdAt);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Setups: saved chart layouts. Keys 1–9 switch"
        className={cn("h-8 pl-3 pr-2.5 rounded-full text-[12.5px] font-medium whitespace-nowrap flex items-center gap-1.5 transition-colors max-w-[220px]", open ? "bg-elevated-2 text-sel" : "text-txt-secondary hover:text-txt-primary hover:bg-elevated")}
      >
        <Stack size={15} className="shrink-0" />
        <span className="truncate">{active ? active.name : "Setups"}</span>
        <CaretDown size={11} className="shrink-0 opacity-70" />
      </button>

      {toast && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-[60] whitespace-nowrap rounded-lg bg-chip border border-white/[0.1] px-3 py-1.5 text-[12px] text-white shadow-lg">{toast}</div>
      )}

      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-[340px] rounded-xl border border-white/[0.12] bg-popover shadow-2xl p-1.5 text-[12.5px]">
          <div className="px-2.5 pt-1.5 pb-1 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-txt-muted">Your setups</span>
            <span className="text-[11px] text-txt-muted">{list.length}/{MAX_SETUPS}</span>
          </div>
          {mine.length === 0 && <div className="px-2.5 py-2 text-txt-muted">Save how your chart looks now, then switch back with one key.</div>}
          <div className="max-h-[300px] overflow-y-auto">
            {mine.map((s) => (
              <SetupRow key={s.id} s={s} active={s.id === activeId} onApply={() => { apply(s); setOpen(false); flash(`Setup: ${s.name}`); }} onFlash={flash} />
            ))}
          </div>

          <div className="px-1 pt-1.5 pb-1">
            {naming == null ? (
              <button onClick={() => setNaming("")} disabled={list.length >= MAX_SETUPS} className="w-full h-8 rounded-lg border border-dashed border-white/[0.14] text-txt-secondary hover:text-white hover:border-white/[0.25] disabled:opacity-40">
                + Save current chart as a setup
              </button>
            ) : (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    autoFocus value={naming} maxLength={32} placeholder="Setup name, e.g. Scalp BTC"
                    onChange={(e) => setNaming(e.target.value)}
                    onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") saveNew(); if (e.key === "Escape") setNaming(null); }}
                    className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-elevated border border-white/[0.1] focus:border-white/[0.25] outline-none text-white placeholder:text-[#5A5A62]"
                  />
                  <button onClick={saveNew} className="h-8 px-3 rounded-lg bg-white/[0.12] font-semibold text-white hover:bg-white/[0.16]">Save</button>
                </div>
                <label className="flex items-center gap-2 px-1 text-[12px] text-txt-secondary cursor-pointer select-none">
                  <input type="checkbox" checked={withLook} onChange={(e) => setWithLook(e.target.checked)} className="accent-white" />
                  Include chart colours
                </label>
              </div>
            )}
          </div>

          <div className="mt-1 pt-1.5 border-t border-white/[0.06]">
            <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-txt-muted">Starters</div>
            {STARTER_SETUPS.map((s) => (
              <div key={s.id} className="group flex items-center gap-2 h-9 px-2.5 rounded-lg hover:bg-elevated">
                <button onClick={() => { apply(s); setOpen(false); flash(`Setup: ${s.name}`); }} className="flex-1 min-w-0 text-left text-txt-primary truncate">
                  {s.name}
                  <span className="ml-2 text-[11.5px] text-txt-muted">{STARTER_SUB[s.id]}</span>
                </button>
                <button
                  onClick={() => { const c = useSetups.getState().copy(s); if (c) flash(`Saved a copy${c.slot ? ` · key ${c.slot}` : ""}`); }}
                  className="opacity-0 group-hover:opacity-100 text-[11.5px] text-txt-secondary hover:text-white"
                >Save a copy</button>
              </div>
            ))}
          </div>
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] text-txt-muted border-t border-white/[0.06] mt-1">Press 1–9 to switch. Drawings stay per coin.</div>
        </div>
      )}
    </div>
  );
}

const STARTER_SUB: Record<string, string> = {
  "starter:orderflow": "5m · VWAP, delta, CVD, bubbles",
  "starter:scalp": "1m · book heatmap, bubbles",
  "starter:swing": "4h · profile, liq map, OI, EMAs",
};

function SetupRow({ s, active, onApply, onFlash }: { s: Setup; active: boolean; onApply: () => void; onFlash: (m: string) => void }) {
  const { update, rename, remove, toggleStar, setSlot } = useSetups.getState();
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  if (editing != null) {
    return (
      <div className="flex items-center gap-1.5 px-1 py-1">
        <input
          autoFocus value={editing} maxLength={32}
          onChange={(e) => setEditing(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { rename(s.id, editing); setEditing(null); } if (e.key === "Escape") setEditing(null); }}
          className="flex-1 h-8 px-2.5 rounded-lg bg-elevated border border-white/[0.1] outline-none text-white"
        />
        <button onClick={() => { rename(s.id, editing); setEditing(null); }} className="h-8 px-3 rounded-lg bg-white/[0.12] font-semibold text-white">OK</button>
      </div>
    );
  }
  return (
    <div className={cn("relative group flex items-center gap-2 h-9 px-2 rounded-lg", active ? "bg-elevated-2" : "hover:bg-elevated")}>
      <span className={cn("w-5 h-5 shrink-0 rounded-md flex items-center justify-center text-[11px] font-semibold ds-num", s.slot ? "bg-elevated-2 text-txt-secondary" : "text-transparent")}>{s.slot ?? "·"}</span>
      <button onClick={onApply} className={cn("flex-1 min-w-0 text-left truncate", active ? "text-sel font-medium" : "text-txt-primary")}>{s.name}</button>
      {active && <Check size={13} className="text-sel shrink-0" />}
      <button onClick={() => toggleStar(s.id)} title={s.starred ? "Unstar" : "Star (keeps it at the top)"} className={cn("shrink-0", s.starred ? "text-[#E8D3AE]" : "text-txt-muted opacity-0 group-hover:opacity-100 hover:text-white")}>
        <Star size={14} weight={s.starred ? "fill" : "regular"} />
      </button>
      <button onClick={() => setMenu((v) => !v)} title="More" className="shrink-0 text-txt-muted hover:text-white"><DotsThree size={18} weight="bold" /></button>
      {menu && (
        <div className="absolute right-1 top-[calc(100%-2px)] z-[55] w-[210px] rounded-xl border border-white/[0.12] bg-popover p-1 shadow-xl" onMouseLeave={() => { setMenu(false); setConfirmDel(false); }}>
          <MenuItem onClick={() => { update(s.id); setMenu(false); onFlash(`Updated “${s.name}”`); }}>Save current chart into it</MenuItem>
          <MenuItem onClick={() => { setEditing(s.name); setMenu(false); }}>Rename</MenuItem>
          <MenuItem onClick={async () => { try { await navigator.clipboard.writeText(await setupLink(s)); onFlash("Link copied. Anyone signed in can save a copy"); } catch { onFlash("Couldn't copy the link"); } setMenu(false); }}>
            <LinkSimple size={14} /> Copy share link
          </MenuItem>
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] text-txt-muted">Key</div>
          <div className="px-2 pb-1.5 grid grid-cols-10 gap-0.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <button key={n} onClick={() => setSlot(s.id, n)} className={cn("h-6 rounded text-[11px] ds-num", s.slot === n ? "bg-white/[0.16] text-white" : "text-txt-secondary hover:bg-elevated-2")}>{n}</button>
            ))}
            <button onClick={() => setSlot(s.id, null)} title="No key" className={cn("h-6 rounded text-[11px]", s.slot == null ? "bg-white/[0.16] text-white" : "text-txt-secondary hover:bg-elevated-2")}>–</button>
          </div>
          <div className="border-t border-white/[0.06] mt-0.5 pt-0.5">
            {confirmDel ? (
              <MenuItem danger onClick={() => { remove(s.id); setMenu(false); onFlash(`Deleted “${s.name}”`); }}>Click again to delete</MenuItem>
            ) : (
              <MenuItem danger onClick={() => setConfirmDel(true)}>Delete</MenuItem>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={cn("w-full h-8 px-2.5 rounded-lg flex items-center gap-2 text-left text-[12.5px] transition-colors", danger ? "text-[#F87171] hover:bg-[#EF4444]/[0.08]" : "text-txt-secondary hover:text-white hover:bg-elevated")}>
      {children}
    </button>
  );
}

/** Shown when the app opens on a shared setup link. */
export function IncomingSetupDialog({ onOpenTerminal }: { onOpenTerminal: () => void }) {
  const incoming = useSetups((s) => s.incoming);
  const setIncoming = useSetups((s) => s.setIncoming);
  if (!incoming) return null;
  const tf = incoming.data["mako:chart:interval"];
  let count = 0;
  try { count = Object.values(JSON.parse(incoming.data["mako:chart:indicators:v2"] ?? "{}")).filter((v) => v === "on").length; } catch { /* ignore */ }
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" onMouseDown={() => setIncoming(null)}>
      <div onMouseDown={(e) => e.stopPropagation()} className="w-[400px] rounded-2xl border border-white/[0.12] bg-popover p-5 shadow-2xl">
        <div className="text-[12px] text-txt-muted">Setup shared with you</div>
        <div className="mt-1 text-[18px] font-semibold text-white">{incoming.name}</div>
        <div className="mt-1 text-[12.5px] text-txt-secondary">{[tf, count ? `${count} indicator${count === 1 ? "" : "s"}` : null, incoming.look ? "chart colours" : null].filter(Boolean).join(" · ")}</div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={() => setIncoming(null)} className="h-9 px-4 rounded-lg text-[13px] text-txt-secondary hover:text-white">Cancel</button>
          <button
            onClick={() => {
              const st = useSetups.getState();
              const c = st.copy(incoming);
              if (c) st.apply(c);
              setIncoming(null);
              onOpenTerminal();
            }}
            className="h-9 px-4 rounded-lg bg-white text-[13px] font-semibold text-black hover:bg-white/90"
          >Save a copy & open</button>
        </div>
      </div>
    </div>
  );
}
