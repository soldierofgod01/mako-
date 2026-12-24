"use client";
// ════════════════════════════════════════════════════════════════
// Search window — "/" or Ctrl/⌘ K, or Search in the rail. Finds coins and
// does things: "eth 4h", "btc options", "cvd", "squeeze", "settings".
// Built on the Command Palette by Holo (@vovalopuh13 on 21st.dev, MIT, see
// THIRD_PARTY_NOTICES.md): fuzzy match with lit letters, gliding highlight,
// preview pane. Restyled for Mako and wired to its pages.
// ════════════════════════════════════════════════════════════════
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  ArrowDown, ArrowUp, BookOpen, ChartBar, ChartLine, ChartLineUp, Clock, GearSix, KeyReturn, ListDashes, MagnifyingGlass, Pulse, Question, Rows, SidebarSimple, Stack, type Icon,
} from "@phosphor-icons/react";
import { useAppStore } from "@/stores/app-store";
import { TokenIcon } from "@/components/scanner/token-icon";
import { CoinGlance } from "@/components/screener/coin-card";
import { Pct, price, usd } from "@/components/screener/format";
import { DEFAULT_INDICATORS, INDICATORS, type Indicators } from "@/components/bias/orderflow-chart";
import { STUDIES } from "@/components/bias/studies";
import { VIEWS } from "@/components/analytics/analytics-module";
import { sendCommand } from "@/lib/commands";
import { fuzzy } from "@/lib/fuzzy";
import { CHART_INTERVALS, INTERVAL_LABEL, type ChartInterval } from "@/lib/hooks/use-orderflow";
import { usePrefs, type SettingsTab } from "@/lib/prefs/prefs";
import { STARTER_SETUPS, useSetups } from "@/lib/prefs/setups";
import { PRESETS, type ScreenerRow } from "@/lib/screener/build";
import { fetchScreener, SCREENER_KEY } from "@/lib/screener/fetch";
import { cn } from "@/lib/utils";
import { startMakoTour } from "./mako-tour";

interface Market { symbol: string; coin: string; markPrice: number; volume24hUsd: number; priceChange24hPct?: number }

interface Item {
  id: string;
  group: string;
  title: string;
  /** Shown on the right of the row. */
  note?: React.ReactNode;
  /** Extra words that find it. */
  words?: string;
  icon?: Icon;
  coin?: string;
  shortcut?: string;
  about?: string;
  run: () => void;
}
type Hit = Item & { idx: number[]; score: number };

const RECENT_KEY = "mako:finder:recent";
/** Whole pages come before a chart indicator with a similar name ("options", "vol"). */
const lift = (a: Item) => (a.group === "Go to" ? -4 : 0);
const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } };

const VIEW_ABOUT: Record<string, string> = {
  overview: "Price, open interest, funding, volume, sharps vs donors and returns by hour.",
  levels: "Gamma strikes, cost basis, liquidations and swings merged into one ranked list.",
  pulse: "Leverage, funding and positioning pressure, with history.",
  vol: "Expected range, implied vs realised, term structure, skew and the volatility surface.",
  opt: "Call and put walls, today's priced range, gamma by strike and open interest by expiry.",
  basis: "Where tracked traders entered, who's underwater and where clusters sit.",
};
const SETTINGS: { tab: SettingsTab; title: string; words: string; about: string }[] = [
  { tab: "profile", title: "Settings: Profile", words: "photo avatar username name handle", about: "Your photo, display name and username." },
  { tab: "plan", title: "Settings: Plan and billing", words: "pro upgrade subscription pay price", about: "Your plan, renewal date and payment." },
  { tab: "trading", title: "Settings: Trading", words: "start page default coin timeframe toolbar pinned", about: "Start page, default coin and timeframe, and which timeframes sit on the toolbar." },
  { tab: "chart", title: "Settings: Chart look", words: "theme colours colors grid timezone candles watermark", about: "Themes, candle colours, grid, timezone and more." },
];

/** "4h", "1D", "1M" (month) vs "1m" (minute). */
function toInterval(s: string): ChartInterval | null {
  if (s in CHART_INTERVALS) return s as ChartInterval;
  const l = s.toLowerCase();
  return l in CHART_INTERVALS ? (l as ChartInterval) : null;
}

function Lit({ text, idx }: { text: string; idx: number[] }) {
  if (!idx.length) return <>{text}</>;
  const on = new Set(idx);
  return <>{Array.from(text).map((c, i) => (on.has(i) ? <span key={i} className="text-white underline decoration-[#A9C7EC] decoration-2 underline-offset-[3px]">{c}</span> : c))}</>;
}

function KeyCap({ down, children }: { down?: boolean; children: React.ReactNode }) {
  return (
    <kbd className={cn("grid h-5 min-w-5 place-items-center rounded border border-white/[0.14] bg-elevated px-1 font-sans text-[11px] text-txt-secondary transition-[transform,box-shadow] duration-75", down ? "translate-y-px shadow-none" : "shadow-[0_1.5px_0_rgba(255,255,255,0.14)]")}>{children}</kbd>
  );
}

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <Palette onClose={onClose} /> : null;
}

function Palette({ onClose }: { onClose: () => void }) {
  const { biasCoin, setBiasCoin, setActiveModule } = useAppStore();
  const setups = useSetups((s) => s.list);
  const openSettings = usePrefs((s) => s.openSettings);
  const reduce = !!useReducedMotion();
  const uid = useId();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [pressed, setPressed] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Read once: the window is remounted every time it opens.
  const [saved] = useState(() => ({
    recent: read<string[]>(RECENT_KEY, []),
    favs: read<string[]>("mako:screener:favs", []),
    indicators: { ...DEFAULT_INDICATORS, ...read<Partial<Indicators>>("mako:chart:indicators:v2", {}) },
  }));

  // Focus goes back to where it was.
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    return () => { if (document.activeElement === document.body) was?.focus?.({ preventScroll: true }); };
  }, []);

  const { data: markets, isError } = useQuery({
    queryKey: ["finder-markets"],
    queryFn: async (): Promise<Market[]> => {
      const r = await fetch("/api/scanner");
      if (!r.ok) throw new Error("markets");
      return (await r.json()).markets ?? [];
    },
    staleTime: 60_000,
  });
  const { data: screener } = useQuery({ queryKey: SCREENER_KEY, queryFn: fetchScreener, staleTime: 30_000, refetchOnWindowFocus: false });
  const rowOf = useMemo(() => new Map((screener?.rows ?? []).map((r) => [r.coin, r])), [screener]);

  const actions = useMemo(() => {
    const go = (m: string) => setActiveModule(m);
    const list: Item[] = [
      { id: "p:screener", group: "Go to", title: "Screener", icon: Rows, words: "markets table", about: "Every liquid Hyperliquid perp in one live table.", run: () => go("screener") },
      { id: "p:terminal", group: "Go to", title: "Terminal", icon: Pulse, words: "chart order book", about: "Chart, order book, and the range and flow read.", run: () => go("terminal") },
      ...VIEWS.map((v): Item => ({
        id: `v:${v.id}`, group: "Go to", title: v.id === "overview" ? "Analytics" : `Analytics: ${v.label}`, icon: ChartBar, words: `${v.label} ${v.id === "vol" ? "iv dvol skew surface" : v.id === "opt" ? "gamma walls max pain" : ""}`,
        about: VIEW_ABOUT[v.id], run: () => { sendCommand("analytics", { view: v.id }); go("analytics"); },
      })),
      ...(Object.keys(CHART_INTERVALS) as ChartInterval[]).map((tf): Item => ({
        id: `tf:${tf}`, group: "Timeframe", title: `${INTERVAL_LABEL[tf]} chart`, icon: Clock, words: `timeframe ${tf}`,
        about: `Switch the Terminal chart to ${INTERVAL_LABEL[tf]}.`, run: () => { sendCommand("terminal", { tf }); go("terminal"); },
      })),
      ...INDICATORS.map((i): Item => {
        const on = saved.indicators[i.id] !== "off";
        return {
          id: `i:${i.id}`, group: "Chart", title: `${on ? "Remove" : "Add"} ${i.label}`, icon: ChartLineUp, words: `indicator ${i.desc}`, note: on ? "On chart" : undefined,
          about: `${i.desc}.`, run: () => { sendCommand("terminal", { indicator: i.id }); go("terminal"); },
        };
      }),
      ...STUDIES.map((d): Item => ({
        id: `s:${d.type}`, group: "Chart", title: `Add ${d.label}`, icon: ChartLine, words: `indicator technical ${d.type}`, about: `${d.desc}.`,
        run: () => { sendCommand("terminal", { study: d.type }); go("terminal"); },
      })),
      ...(["normal", "log", "pct"] as const).map((scale): Item => ({
        id: `sc:${scale}`, group: "Chart", title: `${{ normal: "Normal", log: "Logarithmic", pct: "Percentage" }[scale]} price scale`, icon: ChartLineUp, words: "scale axis",
        about: "How the chart's price axis is drawn.", run: () => { sendCommand("terminal", { scale }); go("terminal"); },
      })),
      { id: "t:book", group: "Chart", title: "Show or hide the order book", icon: ListDashes, words: "panel depth", about: "The live order book beside the chart.", run: () => { sendCommand("terminal", { toggle: "book" }); go("terminal"); } },
      { id: "t:panel", group: "Chart", title: "Show or hide the Bias panel", icon: SidebarSimple, words: "range flow panel", about: "The range and flow cards on the right.", run: () => { sendCommand("terminal", { toggle: "panel" }); go("terminal"); } },
      ...PRESETS.filter((p) => p.id !== "all").map((p): Item => ({
        id: `pr:${p.id}`, group: "Screens", title: p.label, icon: Rows, words: "screen filter preset", about: `${p.hint}.`, run: () => { sendCommand("screener", { preset: p.id }); go("screener"); },
      })),
      ...[...setups, ...STARTER_SETUPS].map((s): Item => ({
        id: `su:${s.id}`, group: "Setups", title: s.name, icon: Stack, words: "setup layout", shortcut: s.slot ? String(s.slot) : undefined, note: s.starter ? "Starter" : undefined,
        about: "Switch the chart to this saved layout. Your drawings stay.", run: () => { useSetups.getState().apply(s); go("terminal"); },
      })),
      ...SETTINGS.map((s): Item => ({ id: `se:${s.tab}`, group: "Mako", title: s.title, icon: GearSix, words: s.words, shortcut: s.tab === "profile" ? "," : undefined, about: s.about, run: () => openSettings(s.tab) })),
      { id: "tour", group: "Mako", title: "Take the tour", icon: Question, words: "help guide walkthrough", about: "A two-minute walk through every page.", run: startMakoTour },
    ];
    return list;
  }, [saved, setups, setActiveModule, openSettings]);

  const groups = useMemo(() => {
    const all = markets ?? [];
    const byCoin = new Map(all.map((m) => [m.coin, m]));
    const openCoin = (coin: string, then?: () => void) => {
      try { localStorage.setItem(RECENT_KEY, JSON.stringify([coin, ...saved.recent.filter((c) => c !== coin)].slice(0, 6))); } catch { /* ignore */ }
      setBiasCoin(coin);
      if (then) then(); else setActiveModule("terminal");
    };
    const coinItem = (m: Market, group: string, idx: number[] = [], score = 0): Hit => ({ id: `${group}:${m.coin}`, group, title: m.coin, coin: m.coin, idx, score, run: () => openCoin(m.coin) });
    const s = q.trim();
    const out: { name: string; rows: Hit[] }[] = [];
    const add = (name: string, rows: Hit[]) => { if (rows.length) out.push({ name, rows }); };

    if (!s) {
      const pick = (cs: string[]) => cs.map((c) => byCoin.get(c)).filter((m): m is Market => !!m);
      const recent = pick(saved.recent).filter((m) => m.coin !== biasCoin).slice(0, 3);
      const favs = pick(saved.favs).filter((m) => !recent.includes(m)).slice(0, 5);
      const used = new Set([...recent, ...favs]);
      add("Recent", recent.map((m) => coinItem(m, "Recent")));
      add("Favourites", favs.map((m) => coinItem(m, "Favourites")));
      add("Most traded", all.filter((m) => !used.has(m)).slice(0, Math.max(3, 8 - used.size)).map((m) => coinItem(m, "Most traded")));
      add("Go to", actions.filter((a) => a.group === "Go to").slice(0, 3).map((a) => ({ ...a, idx: [], score: 0 })));
      return out;
    }

    // "eth 4h", "btc options", "sol cvd": a coin plus something to do with it.
    const words = s.split(/\s+/);
    const exact = (w: string) => all.find((m) => m.coin.toLowerCase() === w.toLowerCase() || m.symbol.toLowerCase() === w.toLowerCase());
    if (words.length > 1) {
      const first = exact(words[0]);
      const m = first ?? exact(words[words.length - 1]);
      const rest = (first ? words.slice(1) : words.slice(0, -1)).join(" ");
      if (m) {
        const tf = toInterval(rest);
        const hits = tf
          ? actions.filter((a) => a.id === `tf:${tf}`)
          : actions.filter((a) => /^(v|i|s|su|tf):/.test(a.id)).map((a) => ({ a, f: fuzzy(a.title, rest) ?? (a.words?.toLowerCase().includes(rest.toLowerCase()) ? { score: 40 } : null) })).filter((x) => x.f).sort((x, y) => x.f!.score + lift(x.a) - y.f!.score - lift(y.a)).slice(0, 5).map((x) => x.a);
        add(m.coin, hits.map((a) => ({ ...a, id: `c:${a.id}`, group: m.coin, coin: m.coin, title: `${m.coin} · ${a.title}`, idx: [], score: -10, run: () => openCoin(m.coin, a.run) })));
        if (hits.length) return out;
      }
    }

    const up = s.toUpperCase();
    const coins = all
      .map((m) => { const c = m.coin.toUpperCase(); const at = c.indexOf(up); return at < 0 ? null : coinItem(m, "Coins", Array.from({ length: up.length }, (_, i) => at + i), c === up ? 0 : at === 0 ? 1 : 2); })
      .filter((x): x is Hit => !!x)
      .sort((a, b) => a.score - b.score) // stable, so ties keep volume order
      .slice(0, 8);
    const tf = toInterval(s);
    const hits: Hit[] = [];
    for (const a of actions) {
      if (tf && a.id === `tf:${tf}`) { hits.push({ ...a, idx: [], score: -5 }); continue; }
      const f = fuzzy(a.title, s);
      if (f) hits.push({ ...a, idx: f.idx, score: f.score + lift(a) });
      else if (s.length > 1 && a.words?.toLowerCase().includes(s.toLowerCase())) hits.push({ ...a, idx: [], score: 40 });
    }
    hits.sort((a, b) => a.score - b.score);
    const byGroup = new Map<string, Hit[]>();
    for (const h of hits.slice(0, 14)) byGroup.set(h.group, [...(byGroup.get(h.group) ?? []), h]);
    // A coin whose name starts with what you typed wins; otherwise the best action does.
    const coinsFirst = coins.length > 0 && (coins[0].score < 2 || !hits.length || hits[0].score > 8) && !(tf && coins[0].score > 0);
    if (coinsFirst) add("Coins", coins);
    for (const [name, rows] of byGroup) add(name, rows);
    if (!coinsFirst) add("Coins", coins);
    return out;
  }, [q, markets, actions, saved, biasCoin, setBiasCoin, setActiveModule]);

  const flat = groups.flatMap((g) => g.rows);
  const at = Math.min(sel, flat.length - 1);
  const cur = flat[at];
  useEffect(() => { listRef.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: at === 0 ? "end" : "nearest" }); }, [at]);

  const run = (it?: Hit) => { if (!it) return; onClose(); it.run(); };
  const flash = (k: string) => { setPressed(k); window.setTimeout(() => setPressed(null), 140); };
  const onKey = (e: React.KeyboardEvent) => {
    const n = Math.max(1, flat.length);
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((at + 1) % n); flash("down"); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((at - 1 + n) % n); flash("up"); }
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); run(cur); }
    else if (e.key === "Tab") e.preventDefault(); // the window has one control
  };

  let i = -1;
  return (
    <div className="mako-scrim fixed inset-0 z-[90] flex items-start justify-center px-4 pt-[12vh] bg-black/60 backdrop-blur-[3px]" onMouseDown={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label="Search"
        className="mako-window w-full max-w-[760px] rounded-2xl border border-white/[0.12] bg-popover shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_32px_80px_-16px_rgba(0,0,0,0.95)] overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 h-14 border-b border-border">
          <MagnifyingGlass size={20} className="text-txt-muted shrink-0" />
          <input
            autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
            role="combobox" aria-expanded aria-controls={`${uid}l`} aria-activedescendant={cur ? `${uid}${at}` : undefined} aria-label="Search coins and actions"
            placeholder="Search a coin, or try “eth 4h”" autoComplete="off" spellCheck={false}
            className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-txt-primary placeholder:text-txt-muted"
          />
          <KeyCap>esc</KeyCap>
        </div>

        <div className="grid sm:grid-cols-[1fr_304px] h-[min(420px,58vh)]">
          <div ref={listRef} id={`${uid}l`} role="listbox" aria-label="Results" className="relative overflow-y-auto p-2 min-h-0">
            {!flat.length && (
              <div className="h-full grid place-items-center px-6 text-center text-[13px] text-txt-muted">
                {isError ? "Couldn’t load markets. Try again in a moment." : !markets ? "Loading markets…" : <span>Nothing matches “{q.trim()}”.<br />Try a coin, a timeframe or an indicator.</span>}
              </div>
            )}
            {groups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name} className="pb-1">
                <p className="px-3 pt-2 pb-1 text-[11px] font-medium text-txt-muted">{g.name}</p>
                {g.rows.map((it) => {
                  i++;
                  const n = i, on = n === at;
                  return (
                    <div
                      key={it.id} id={`${uid}${n}`} data-i={n} role="option" aria-selected={on}
                      onMouseMove={() => { if (!on) setSel(n); }} onClick={() => run(it)}
                      className="relative flex items-center gap-3 h-10 px-3 rounded-lg cursor-pointer select-none active:scale-[0.99] transition-transform motion-reduce:transform-none"
                    >
                      {on && <motion.span layoutId={`${uid}pill`} transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 700, damping: 48 }} className="absolute inset-0 rounded-lg bg-white/[0.08]" />}
                      <span className="relative w-[22px] grid place-items-center text-txt-muted">
                        {it.coin ? <TokenIcon symbol={it.coin} size={22} /> : it.icon ? <it.icon size={18} className={on ? "text-txt-primary" : undefined} /> : <BookOpen size={18} />}
                      </span>
                      <span className={cn("relative min-w-0 flex-1 truncate text-[14px]", it.coin ? "font-semibold text-txt-primary" : on ? "text-txt-primary" : "text-txt-secondary")}><Lit text={it.title} idx={it.idx} /></span>
                      {it.coin && !it.icon && <CoinNote m={markets?.find((m) => m.coin === it.coin)} />}
                      {it.note && <span className="relative text-[12px] text-txt-muted">{it.note}</span>}
                      {it.shortcut && <span className="relative"><KeyCap>{it.shortcut}</KeyCap></span>}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="hidden sm:block border-l border-border bg-white/[0.015] overflow-hidden">
            {cur && <Preview key={cur.coin ?? cur.id} it={cur} row={cur.coin ? rowOf.get(cur.coin) : undefined} m={cur.coin ? markets?.find((m) => m.coin === cur.coin) : undefined} />}
          </div>
        </div>

        <div className="flex items-center gap-4 px-5 h-10 border-t border-border text-[12px] text-txt-muted">
          <span className="flex items-center gap-1.5"><KeyCap down={pressed === "up"}><ArrowUp size={11} /></KeyCap><KeyCap down={pressed === "down"}><ArrowDown size={11} /></KeyCap> move</span>
          <span className="flex items-center gap-1.5"><KeyCap><KeyReturn size={11} /></KeyCap> open</span>
          <span className="ml-auto flex items-center gap-1.5">Press <KeyCap>/</KeyCap> anywhere</span>
        </div>
      </div>
    </div>
  );
}

function CoinNote({ m }: { m?: Market }) {
  if (!m) return null;
  return (
    <span className="relative flex items-baseline gap-3 ds-num text-[13px]">
      <span className="text-txt-secondary">{price(m.markPrice)}</span>
      <span className="w-[60px] text-right text-[12px]">{m.priceChange24hPct == null ? <span className="text-txt-muted">{usd(m.volume24hUsd)}</span> : <Pct v={m.priceChange24hPct} />}</span>
    </span>
  );
}

function Preview({ it, row, m }: { it: Hit; row?: ScreenerRow; m?: Market }) {
  if (it.coin && row) return <div className="mako-preview"><CoinGlance row={row} /></div>;
  if (it.coin) {
    return (
      <div className="mako-preview p-5">
        <TokenIcon symbol={it.coin} size={36} />
        <p className="mt-3 text-[15px] font-semibold text-txt-primary">{it.coin}</p>
        {m && <p className="mt-1 ds-num text-[13px] text-txt-secondary">{price(m.markPrice)} · {usd(m.volume24hUsd)} traded in 24h</p>}
        <p className="mt-3 text-[13px] leading-[1.5] text-txt-muted">Under $500K a day, so it isn&rsquo;t in the Screener. The chart and order book still work.</p>
      </div>
    );
  }
  const I = it.icon ?? BookOpen;
  return (
    <div className="mako-preview p-5">
      <span className="grid place-items-center w-12 h-12 rounded-xl bg-white/[0.06] border border-white/[0.08] text-txt-primary"><I size={24} /></span>
      <p className="mt-4 text-[15px] font-semibold text-txt-primary">{it.title}</p>
      {it.about && <p className="mt-1.5 text-[13px] leading-[1.5] text-txt-secondary">{it.about}</p>}
    </div>
  );
}
