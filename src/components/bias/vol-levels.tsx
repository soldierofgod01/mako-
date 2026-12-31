"use client";
import { CARD_TITLE } from "@/components/analytics/charts";
import { useId, useState } from "react";
import { useSize } from "@/components/analytics/mini-chart";
import { H4, fmtDate, fmtPx, steady, useTween } from "@/components/bias/vol-cone";
import { Segmented } from "@/components/ui/segmented";
import { WALL_SCOPES, type StrikeGamma, type WallScope } from "@/lib/vol/options";
import { fmtExpiry, fmtPct, levelsView, pctFrom, type AnchoredRange, type LevelsView } from "@/lib/vol/levels";
import type { VolState } from "@/lib/vol/use-vol";
import { cn } from "@/lib/utils";

// ════════════════════════════════════════════════════════════════
// Options tab (Analytics, Pro).
//   Levels card: price with today's and this week's priced ranges on the left,
//   option gamma at each strike on the right, both on ONE price axis, so a wall
//   lines up with where price is. Same walls and ranges as the Terminal chart's
//   "Options levels" indicator (lib/vol/levels.ts).
//   Open interest card: calls and puts per expiry, every expiry labelled.
// Walls say where open interest sits, never which way dealers hedge.
// ════════════════════════════════════════════════════════════════

const CALL_C = "#2BD4D9";
const PUT_C = "#F0643C";
const BAND = "#E4E4E7";
const NUM = "var(--font-mono, ui-monospace)";
const DAY = 86_400_000;

/** $28.3M, $860M, $4.7B: enough digits to compare, no more. */
export function usdShort(x: number): string {
  const [v, u] = x >= 1e9 ? [x / 1e9, "B"] : x >= 1e6 ? [x / 1e6, "M"] : x >= 1e3 ? [x / 1e3, "K"] : [x, ""];
  return `$${v >= 100 || !u ? v.toFixed(0) : v.toFixed(1)}${u}`;
}

const Swatch = ({ color, o = 1, children }: { color: string; o?: number; children: React.ReactNode }) => (
  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: color, opacity: o }} />{children}</span>
);

// ─── Levels ─────────────────────────────────────────────────────

export function OptionsLevelsCard({ vol, spot }: { vol: VolState; spot: number | null }) {
  const [scope, setScope] = useState<WallScope>("30d");
  const v = levelsView(vol, spot, scope);
  if (!v || !vol.surface || (!v.moves.length && !v.ranges.length)) return null;
  const now = vol.updatedAt ?? vol.price?.[vol.price.length - 1]?.t ?? 0;
  const { head, sub } = levelsRead(v, vol.coin);
  const short: Record<WallScope, string> = { near: "Next expiry", "30d": "30 days", all: "All" };
  const m30 = v.moves.find((m) => m.key === "1m");
  const cells = [
    ...v.ranges.map((r) => ({ key: r.key as string, name: r.key === "1d" ? "Today, to 08:00 UTC" : `This week, to ${fmtExpiry(r.end)}`, lo: r.lo, hi: r.hi })),
    ...(m30 ? [{ key: "1m", name: "Next 30 days", lo: m30.lo, hi: m30.hi }] : []),
  ];
  const lo = Math.min(v.spot, ...cells.map((c) => c.lo)), hi = Math.max(v.spot, ...cells.map((c) => c.hi));
  const at = (p: number) => 2 + ((p - lo) / (hi - lo || 1)) * 96;
  return (
    <section data-pop="" className="xl:col-span-6 relative rounded-lg border border-border bg-tile flex flex-col min-w-0 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className={CARD_TITLE}>{vol.coin} Options Levels</h3>
          <p className="mt-1 ds-num text-[24px] leading-[1.1] font-semibold tracking-[-0.02em] text-txt-primary">{head}</p>
          <p className="mt-1.5 ds-num text-[13px] leading-[1.45] text-txt-secondary">{sub}</p>
        </div>
        <Segmented size="sm" label="Which expiries" value={scope} onChange={setScope}
          options={(["near", "30d", "all"] as const).map((m) => ({ v: m, label: short[m], tip: WALL_SCOPES.find((o) => o.v === m)!.sub }))} />
      </div>
      <div className="mt-4 h-[420px]">
        <LevelsChart v={v} price={vol.price ?? []} strikes={vol.surface.strikes[scope]} now={now} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-txt-secondary">
        <Swatch color={PUT_C}>Puts</Swatch>
        <Swatch color={CALL_C}>Calls</Swatch>
        <Swatch color={BAND} o={0.5}>Range options priced (1σ, about 68%)</Swatch>
        <span className="text-txt-muted">{v.wallsWhy ? `${v.wallsWhy}.` : "Walls show where open interest sits, not which way dealers hedge."}</span>
      </div>
      <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-2">
        {cells.map((c) => {
          const out = v.spot > c.hi ? "Price is above" : v.spot < c.lo ? "Price is below" : null;
          return (
            <div key={c.key} className="rounded-lg bg-white/[0.03] px-3 py-2.5 min-w-0">
              <div className="flex justify-between gap-2 text-[12px] leading-4 font-medium">
                <span className="text-txt-secondary truncate">{c.name}</span>
                <span className={cn("whitespace-nowrap", out ? "text-txt-primary" : "text-txt-muted")}>{out ?? "Inside"}</span>
              </div>
              <div className="mt-1 ds-num text-[15px] leading-5 font-semibold text-txt-primary whitespace-nowrap">{steady(c.lo)} – {steady(c.hi)}</div>
              <div className="relative mt-2 h-3">
                <span className="absolute inset-x-0 top-[5px] h-[2px] rounded-full bg-white/[0.08]" />
                <span className="absolute top-[3px] h-[6px] rounded-full" style={{ left: `${at(c.lo)}%`, width: `${at(c.hi) - at(c.lo)}%`, background: BAND, opacity: 0.45 }} />
                <span className="absolute top-0 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-[#131316] bg-[#F4F4F5]" style={{ left: `${at(v.spot)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Headline = where price is against today's priced range; the line under it = how big the move is, then the walls. */
export function levelsRead(v: LevelsView, coin: string): { head: string; sub: string } {
  const d = v.ranges.find((r) => r.key === "1d"), w = v.ranges.find((r) => r.key === "1w");
  const parts: string[] = [];
  let head = `${coin} at ${steady(v.spot)}`;
  if (d) {
    const below = v.spot < d.lo, above = v.spot > d.hi;
    const wBelow = w && v.spot < w.lo, wAbove = w && v.spot > w.hi;
    const which = (below && wBelow) || (above && wAbove) ? "today's and this week's range" : "today's range";
    head = below ? `${coin} fell out of ${which}` : above ? `${coin} broke above ${which}` : `${coin} is inside today's range`;
    const mv = pctFrom(v.spot, d.anchor), times = Math.abs(Math.log(v.spot / d.anchor)) / (d.pct / 100);
    const dir = Math.abs(mv) < 0.05 ? "Flat" : `${mv > 0 ? "Up" : "Down"} ${Math.abs(mv).toFixed(1)}%`;
    parts.push(below || above ? `${dir} since 08:00 UTC, about ${times.toFixed(1)}× the move options priced for the day.` : `${dir} since 08:00 UTC; options priced ±${d.pct.toFixed(1)}% for the day.`);
  }
  if (!v.wallsWhy) {
    const away = (p: number, side: string) => `${Math.abs(pctFrom(p, v.spot)).toFixed(1)}% ${side}`;
    if (v.call && v.put) parts.push(`Call wall ${away(v.call.strike, "above")}, put wall ${away(v.put.strike, "below")}.`);
    else if (v.call) parts.push(`Call wall ${away(v.call.strike, "above")}, no put wall below.`);
    else if (v.put) parts.push(`Put wall ${away(v.put.strike, "below")}, no call wall above.`);
  }
  return { head, sub: parts.join(" ") };
}

/** Where the reader is: a time on the price side, or a strike on the gamma side. */
type Cursor = { t: number } | { k: number };

function LevelsChart({ v, price, strikes, now }: { v: LevelsView; price: { t: number; c: number }[]; strikes: StrikeGamma[]; now: number }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [cur, setCur] = useState<Cursor | null>(null);
  const gid = useId().replace(/:/g, "");
  const day = v.ranges.find((r) => r.key === "1d"), week = v.ranges.find((r) => r.key === "1w");

  // Time: from a day before the week's range opens (at least 6 days back) to where the range ends.
  const t1 = week?.end ?? day?.end ?? now + DAY;
  const t0 = Math.min(week ? week.start - DAY : now, now - 6 * DAY);
  const pts = [...price.map((p) => ({ t: p.t + H4, c: p.c })).filter((p) => p.t < now && p.t >= t0), { t: now, c: v.spot }];

  // Price: everything drawn on the left, plus walls that aren't too far away to be worth the space.
  const nearby = [v.call?.strike, v.put?.strike].filter((k): k is number => k != null && Math.abs(pctFrom(k, v.spot)) <= 12);
  const marks = [...pts.map((p) => p.c), ...v.ranges.flatMap((r) => [r.lo, r.hi]), ...nearby];
  const lo = Math.min(...marks), hi = Math.max(...marks), pad = (hi - lo) * 0.09 || v.spot * 0.01;
  const [yLo, yHi] = useTween([lo - pad, hi + pad]);

  const T = 30, B = 24;
  const ph = Math.max(1, h - T - B);
  const colW = Math.round(Math.min(560, Math.max(230, w * 0.4)));
  const barX = w - colW, strikeX = barX - 12;
  const pw = Math.max(1, barX - 118); // price chart; then the live price tag and the strike labels
  const X = (t: number) => ((t - t0) / (t1 - t0)) * pw;
  const Y = (p: number) => T + ph - ((p - yLo) / (yHi - yLo)) * ph;
  const inside = (p: number) => p >= yLo && p <= yHi;
  const spotY = Y(v.spot);

  // ±1σ grows with √time from where the cycle opened, and reaches its full width when it ends.
  const edgeAt = (r: AnchoredRange, t: number, k: number) => r.anchor * Math.exp(k * (r.pct / 100) * Math.sqrt(Math.min(1, Math.max(0, (t - r.start) / (r.end - r.start)))));
  const edge = (r: AnchoredRange, k: number) => Array.from({ length: 49 }, (_, i) => {
    const t = r.start + (r.end - r.start) * Math.pow(i / 48, 2);
    return `${X(t).toFixed(1)},${Y(edgeAt(r, t, k)).toFixed(1)}`;
  });
  const envelope = (r: AnchoredRange, fill: number, line: number) => (
    <g>
      <path d={`M${edge(r, 1).join("L")}L${edge(r, -1).reverse().join("L")}Z`} fill={BAND} fillOpacity={fill} />
      <path d={`M${edge(r, 1).join("L")}M${edge(r, -1).join("L")}`} fill="none" stroke={BAND} strokeOpacity={line} strokeWidth={1.25} />
    </g>
  );
  const rangeTag = (r: AnchoredRange, y: number, strong: boolean) => {
    const half = strong ? 72 : 82;
    return <text x={Math.min(Math.max(X((r.start + r.end) / 2), half), pw - half)} y={y} textAnchor="middle" fontSize={12} fontWeight={strong ? 600 : 400} fontFamily={NUM} className={strong ? "fill-txt-primary" : "fill-txt-secondary"} stroke="#0D0D10" strokeWidth={4} paintOrder="stroke">{r.label} {steady(r.lo)} – {steady(r.hi)}</text>;
  };
  // Above the range and above any price that passes behind the label.
  const dayMid = day ? Math.min(Math.max(X((day.start + day.end) / 2), 72), pw - 72) : 0;
  const dayTagY = day ? Math.min(Y(day.hi), ...pts.filter((p) => Math.abs(X(p.t) - dayMid) < 80).map((p) => Y(p.c))) - 9 : 0;
  const weekTagY = week ? Math.min(Y(week.hi) - 9, day ? dayTagY - 18 : Infinity) : 0;

  // Dates along the bottom.
  const step = Math.max(1, Math.ceil(62 / (pw / ((t1 - t0) / DAY))));
  const xl: { x: number; label: string; strong?: boolean }[] = [{ x: X(now), label: "now", strong: true }];
  const d0 = new Date(now);
  d0.setHours(0, 0, 0, 0);
  for (const dir of [-1, 1]) for (let i = dir < 0 ? 0 : 1; i < 20; i++) {
    const d = new Date(d0);
    d.setDate(d.getDate() + dir * i * step);
    const x = X(d.getTime());
    if (x > 20 && x < pw - 16 && !xl.some((q) => Math.abs(q.x - x) < 50)) xl.push({ x, label: fmtDate(d.getTime()) });
  }

  // Gamma bars, spaced by real strike distance.
  const rows = strikes.filter((s) => inside(s.strike) && s.call + s.put > 0);
  const max = Math.max(1, ...rows.map((r) => r.call + r.put));
  const gap = rows.reduce((m, r, i) => (i ? Math.min(m, Y(rows[i - 1].strike) - Y(r.strike)) : m), 24);
  const barH = Math.max(2, Math.min(16, gap - 3));
  const wide = colW > 420;
  const tags = new Map<number, { name: string[]; note: string }>();
  const tag = (k: number | undefined, name: string, note: string) => {
    if (k == null) return;
    const cur0 = tags.get(k);
    if (cur0) tags.set(k, { name: [...cur0.name, name], note: "" }); else tags.set(k, { name: [name], note });
  };
  tag(v.call?.strike, "Call wall", v.call && wide ? `${v.call.share.toFixed(0)}% of call gamma` : "");
  tag(v.put?.strike, "Put wall", v.put && wide ? `${v.put.share.toFixed(0)}% of put gamma` : "");
  tag(v.pain?.strike, "Max pain", v.pain ? fmtExpiry(v.pain.expiry) : "");
  const tagLen = (k: number) => { const t = tags.get(k); return t ? 14 + (t.name.join(" + ").length + (t.note ? t.note.length + 1 : 0)) * 6.6 : 4; };
  const scale = Math.min(...rows.map((r) => (colW - tagLen(r.strike)) / Math.max(r.call + r.put, max * 0.02)), (colW - 8) / max);
  // Strike labels: levels first, then the biggest bars, never closer than 18px.
  const named: number[] = [];
  for (const k of [...[...tags.keys()].filter(inside), ...rows.slice().sort((a, b) => b.call + b.put - a.call - a.put).filter((r) => r.call + r.put > max * 0.03).map((r) => r.strike)]) {
    if (!named.some((q) => Math.abs(Y(q) - Y(k)) < 18)) named.push(k);
  }
  const off = [...tags.entries()].filter(([k]) => !inside(k));
  const hot = cur && "k" in cur ? rows.find((r) => r.strike === cur.k) ?? null : null;
  const isWall = (k: number, side: "call" | "put") => (side === "call" ? v.call?.strike === k : v.put?.strike === k);

  // Marker on the price side: on the line in the past, on the priced edges ahead of now.
  const ct = cur && "t" in cur ? cur.t : null;
  const past = ct != null && ct <= now;
  const i1 = past ? Math.max(1, pts.findIndex((p) => p.t >= ct)) : 1;
  const a = pts[i1 - 1], b = pts[i1] ?? a;
  const onLine = past ? a.c + (b.c - a.c) * Math.min(1, Math.max(0, (ct - a.t) / (b.t - a.t || 1))) : v.spot;
  const ahead = ct != null && !past ? (day && ct <= day.end ? day : week ?? null) : null;
  const cx = ct != null ? X(ct) : 0;
  const chip = ct != null ? new Date(Math.round(ct / 3_600_000) * 3_600_000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : "";
  const chipX = Math.min(Math.max(cx, 48), pw - 48);
  const flip = cx > pw - 64;
  const lift = past ? Math.min(0, ...pts.filter((p) => (flip ? X(p.t) > cx - 64 && X(p.t) <= cx : X(p.t) >= cx && X(p.t) < cx + 64)).map((p) => Y(p.c) - Y(onLine))) : 0;
  const value = (p: number, dy: number) => <text x={flip ? -10 : 10} y={dy} textAnchor={flip ? "end" : "start"} fontSize={13} fontWeight={600} fontFamily={NUM} className="fill-txt-primary" stroke="#0D0D10" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">{steady(p)}</text>;

  return (
    <div ref={ref} className="relative h-full select-none cursor-crosshair" onPointerLeave={() => setCur(null)}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        if (x <= pw + 4) { setCur(pts.length > 1 ? { t: Math.min(t1, Math.max(pts[0].t, t0 + (x / pw) * (t1 - t0))) } : null); return; }
        if (x < strikeX - 44 || !rows.length) { setCur(null); return; }
        const k = rows.reduce((m, q) => (Math.abs(Y(q.strike) - y) < Math.abs(Y(m.strike) - y) ? q : m), rows[0]).strike;
        setCur((c) => (c && "k" in c && c.k === k ? c : { k }));
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0" style={{ fontVariantNumeric: "tabular-nums" }}>
          <defs>
            {([["call", CALL_C], ["put", PUT_C]] as const).map(([k, c]) => (
              <linearGradient key={k} id={`${gid}-${k}`} gradientUnits="userSpaceOnUse" x1={0} x2={strikeX - 40} y1={0} y2={0}>
                <stop offset="0" stopColor={c} stopOpacity={0} /><stop offset="1" stopColor={c} stopOpacity={0.8} />
              </linearGradient>
            ))}
          </defs>
          <g className="mako-reveal" style={{ animationDelay: "250ms" }}>
            {week && envelope(week, 0.07, 0.3)}
            {day && envelope(day, 0.2, 0.75)}
          </g>
          {([["call", v.call], ["put", v.put]] as const).map(([k, wall]) => wall && inside(wall.strike) && (
            <rect key={k} className="mako-fade" x={0} y={Y(wall.strike) - 0.75} width={strikeX - 40} height={1.5} fill={`url(#${gid}-${k})`} />
          ))}
          <path className="mako-reveal" d={`M${pts.map((p) => `${X(p.t).toFixed(1)},${Y(p.c).toFixed(1)}`).join("L")}`} fill="none" stroke="#F4F4F5" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={X(now)} cy={spotY} r={9} fill="#E4E4E7" opacity={0.16} />
          <circle cx={X(now)} cy={spotY} r={4} fill="#F4F4F5" stroke="#0D0D10" strokeWidth={2} />
          <g opacity={ct != null ? 0.35 : 1} style={{ transition: "opacity 160ms ease-out" }}>
            {week && rangeTag(week, weekTagY, false)}
            {day && rangeTag(day, dayTagY, true)}
          </g>
          {xl.map((t) => (
            <text key={t.label} x={t.x} y={h - 5} textAnchor="middle" fontSize={11} fontFamily={NUM} opacity={ct != null && Math.abs(t.x - chipX) < 68 ? 0 : 1} style={{ transition: "opacity 120ms ease-out" }} className={t.strong ? "fill-txt-primary" : "fill-txt-muted"}>{t.label}</text>
          ))}
          <line x1={X(now) + 10} x2={pw + 4} y1={spotY} y2={spotY} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 4" />
          <rect x={pw + 6} y={spotY - 10} width={54} height={20} rx={6} fill="#EDEDEF" />
          <text x={pw + 33} y={spotY + 4} textAnchor="middle" fontSize={12} fontWeight={600} fontFamily={NUM} fill="#0D0D10">{steady(v.spot)}</text>

          {/* Gamma at each strike */}
          <text x={barX} y={11} fontSize={12} fontFamily={NUM} className={hot ? "fill-txt-primary" : "fill-txt-muted"}>
            {hot ? `${fmtPx(hot.strike)} (${fmtPct(pctFrom(hot.strike, v.spot))}) · calls ${usdShort(hot.call)} · puts ${usdShort(hot.put)}` : wide ? "Gamma at each strike, $ per 1% move" : "Gamma, $ per 1% move"}
          </text>
          {!rows.length && <text x={barX} y={T + 24} fontSize={12} className="fill-txt-muted">No gamma at these strikes for this choice.</text>}
          {rows.map((r, i) => {
            const y = Y(r.strike), pW = r.put * scale, cW = r.call * scale, seam = r.put > 0 && r.call > 0 && pW > 3 ? 2 : 0;
            const on = hot?.strike === r.strike;
            const slide = "x 260ms cubic-bezier(.22,.8,.3,1), width 260ms cubic-bezier(.22,.8,.3,1), fill-opacity 120ms";
            return (
              <g key={r.strike} opacity={hot && !on ? 0.45 : 1} style={{ transition: "opacity 140ms ease-out" }}>
                <g className="mako-grow-x" style={{ transformBox: "fill-box", transformOrigin: "0 50%", animationDelay: `${i * 18}ms` }}>
                  <rect y={y - barH / 2} height={barH} rx={2} fill={PUT_C} fillOpacity={on || isWall(r.strike, "put") ? 1 : 0.5} style={{ x: barX, width: Math.max(0, pW), transition: slide } as React.CSSProperties} />
                  <rect y={y - barH / 2} height={barH} rx={2} fill={CALL_C} fillOpacity={on || isWall(r.strike, "call") ? 1 : 0.5} style={{ x: barX + pW + seam, width: Math.max(0, cW - seam), transition: slide } as React.CSSProperties} />
                </g>
              </g>
            );
          })}
          {named.map((k) => (
            <text key={k} x={strikeX} y={Y(k) + 4} textAnchor="end" fontSize={12} fontFamily={NUM} fontWeight={tags.has(k) || hot?.strike === k ? 600 : 400} className={tags.has(k) || hot?.strike === k ? "fill-txt-primary" : "fill-txt-muted"}
              opacity={hot && hot.strike !== k && Math.abs(Y(hot.strike) - Y(k)) < 18 ? 0 : 1}>{fmtPx(k)}</text>
          ))}
          {hot && !named.includes(hot.strike) && <text x={strikeX} y={Y(hot.strike) + 4} textAnchor="end" fontSize={12} fontWeight={600} fontFamily={NUM} className="fill-txt-primary">{fmtPx(hot.strike)}</text>}
          {[...tags.entries()].filter(([k]) => inside(k)).map(([k, t]) => {
            const r = rows.find((q) => q.strike === k);
            return (
              <text key={k} y={Y(k) + 4} fontSize={12} fontFamily={NUM} opacity={hot && hot.strike !== k ? 0.45 : 1} style={{ transform: `translateX(${barX + (r ? (r.call + r.put) * scale : 0) + 10}px)`, transition: "transform 260ms cubic-bezier(.22,.8,.3,1), opacity 140ms ease-out" }}>
                <tspan fontWeight={600} className="fill-txt-primary">{t.name.map((n, i) => (i ? n.toLowerCase() : n)).join(" + ")}</tspan>
                {t.note && <tspan dx={6} className="fill-txt-secondary">{t.note}</tspan>}
              </text>
            );
          })}
          {[true, false].map((up) => off.filter(([k]) => k > v.spot === up).map(([k, t], i) => (
            <text key={k} x={w - 2} y={up ? T + 12 + i * 16 : T + ph - i * 16} textAnchor="end" fontSize={12} fontFamily={NUM} className="fill-txt-secondary">{t.name.map((n, j) => (j ? n.toLowerCase() : n)).join(" + ")} {fmtPx(k)} {up ? "↑" : "↓"}</text>
          )))}

          <g pointerEvents="none">
            {hot && <line x1={0} x2={strikeX - 44} y1={0} y2={0} stroke="rgba(255,255,255,0.4)" strokeDasharray="3 4" style={{ transform: `translateY(${Y(hot.strike)}px)`, transition: "transform 120ms ease-out" }} />}
            {ct != null && <line x1={cx} x2={cx} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.35)" />}
            {past && (
              <g transform={`translate(${cx},${Y(onLine)})`}>
                <circle r={10} fill="#F4F4F5" opacity={0.18} />
                <circle r={4.5} fill="#F4F4F5" stroke="#0D0D10" strokeWidth={2} />
                {value(onLine, lift - 12)}
              </g>
            )}
            {ahead && ct != null && [1, -1].map((k) => {
              const p = edgeAt(ahead, ct, k);
              return (
                <g key={k} transform={`translate(${cx},${Y(p)})`}>
                  <circle r={4.5} fill={BAND} stroke="#0D0D10" strokeWidth={2} />
                  {value(p, k > 0 ? -10 : 19)}
                </g>
              );
            })}
            {ct != null && (
              <g transform={`translate(${chipX},${h - 10})`}>
                <rect x={-46} y={-10} width={92} height={20} rx={6} fill="#2A2A30" />
                <text y={4} textAnchor="middle" fontSize={11} fontWeight={500} fontFamily={NUM} className="fill-txt-primary">{chip}</text>
              </g>
            )}
          </g>
        </svg>
      )}
    </div>
  );
}

// ─── Open interest by expiry ────────────────────────────────────

export interface ExpiryOi { expiry: number; days: number; call: number; put: number }

export function oiExpiryHead(rows: ExpiryOi[]): string {
  const tot = rows.reduce((a, r) => a + r.call + r.put, 0);
  const top = rows.slice().sort((a, b) => b.call + b.put - a.call - a.put);
  const share = (r: ExpiryOi) => ((r.call + r.put) / tot) * 100;
  if (!(tot > 0)) return "";
  if (share(top[0]) > 50) return `Over half of it expires on ${fmtExpiry(top[0].expiry)}`;
  if (top[1] && share(top[0]) + share(top[1]) > 50) {
    const [a, b] = [top[0], top[1]].sort((p, q) => p.expiry - q.expiry);
    return `Over half of it expires on two dates: ${fmtExpiry(a.expiry)} and ${fmtExpiry(b.expiry)}`;
  }
  return `Biggest expiry: ${fmtExpiry(top[0].expiry)}, with ${share(top[0]).toFixed(0)}% of it`;
}

export function OiExpiryCard({ coin, rows: all, spot, className }: { coin: string; rows: ExpiryOi[]; spot: number; className?: string }) {
  const [hi, setHi] = useState<number | null>(null);
  const tot = all.reduce((a, r) => a + r.call + r.put, 0);
  const rows = all.filter((r) => r.call + r.put > 0);
  if (!rows.length) return null;
  const max = Math.max(...rows.map((r) => r.call + r.put)), H = 140;
  const hot = rows.find((r) => r.expiry === hi);
  return (
    <section data-pop="" className={cn("relative rounded-lg border border-border bg-tile flex flex-col min-w-0 p-4", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h3 className={CARD_TITLE}>{coin} Open Interest by Expiry</h3>
          <p className="mt-0.5 ds-num text-[15px] leading-5 font-semibold tracking-[-0.01em] text-txt-primary">{oiExpiryHead(rows)}</p>
        </div>
        <div className="ds-num flex items-center gap-x-5 text-[12px] leading-5 text-txt-secondary">
          {hot && <span className="text-txt-primary">{fmtExpiry(hot.expiry)}, {hot.days < 1 ? `${Math.max(1, Math.round(hot.days * 24))}h` : `${Math.round(hot.days)}d`} left</span>}
          <Swatch color={PUT_C}>Puts{hot ? ` ${usdShort(hot.put * spot)}` : ""}</Swatch>
          <Swatch color={CALL_C}>Calls{hot ? ` ${usdShort(hot.call * spot)}` : ""}</Swatch>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto" onPointerLeave={() => setHi(null)}>
        <div className="grid items-end min-w-fit" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(52px, 1fr))` }}>
          {rows.map((r, i) => {
            const t = r.call + r.put, share = (t / tot) * 100, big = share >= 20, on = hi === r.expiry;
            const tone = on || (big && hi == null) ? "text-txt-primary" : "text-txt-secondary";
            const o = hi != null ? (on ? 1 : 0.35) : big ? 1 : 0.55;
            return (
              <div key={r.expiry} className="flex flex-col items-center min-w-0" onPointerEnter={() => setHi(r.expiry)}>
                <span className={cn("ds-num text-[12px] leading-4 font-semibold whitespace-nowrap", tone)}>{share >= 0.5 || on ? usdShort(t * spot) : ""}</span>
                <div className="mt-1 w-[62%] max-w-[44px] flex flex-col gap-[2px] mako-grow transition-opacity duration-150" style={{ opacity: o, animationDelay: `${i * 30}ms` }}>
                  {r.call > 0 && <span className="rounded-t-[4px]" style={{ height: Math.max(1, (r.call / max) * H), background: CALL_C }} />}
                  {r.put > 0 && <span style={{ height: Math.max(1, (r.put / max) * H), background: PUT_C }} />}
                </div>
                <span className={cn("mt-1.5 text-[12px] leading-4 font-medium whitespace-nowrap", tone)}>{fmtExpiry(r.expiry)}</span>
                <span className="ds-num text-[11px] leading-4 text-txt-muted">{share < 0.5 ? "<1%" : `${share.toFixed(0)}%`}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
