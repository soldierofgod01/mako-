"use client";
import { useId, useState } from "react";
import { niceScale, useSize } from "@/components/analytics/mini-chart";

// ════════════════════════════════════════════════════════════════
// Expected-range cone: the last 30 days of price, then a band opening
// out from today showing the ±1σ range priced by each expiry.
//   options coins → ATM IV per listed expiry (total variance interpolated);
//   everyone else → 30-day realised vol at fixed horizons (labelled as such).
// Log-normal: spot · e^(±σ√T). 1σ ≈ 68% odds of finishing inside, not a target.
// ════════════════════════════════════════════════════════════════

export interface ConeNode { days: number; expiry: number; sigma: number /* annual, decimal */; label: string }

const DAY = 86_400_000;
const BAND = "#B26BFF";
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function fmtPx(v: number): string {
  if (v >= 10000) return `${+(v / 1000).toFixed(1)}k`;
  if (v >= 100) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (v >= 1) return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return String(+v.toPrecision(3));
}

/** ±1σ half-width (as a log move) at `days` from now: total variance interpolated between nodes. */
export function coneSigma(nodes: ConeNode[], days: number): number {
  if (days <= 0 || !nodes.length) return 0;
  const tv = (n: ConeNode) => n.sigma * n.sigma * (n.days / 365);
  const first = nodes[0];
  if (days <= first.days) return Math.sqrt(tv(first) * (days / first.days));
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    if (days <= b.days) {
      const w = (days - a.days) / (b.days - a.days);
      return Math.sqrt(tv(a) * (1 - w) + tv(b) * w);
    }
  }
  const last = nodes[nodes.length - 1];
  return last.sigma * Math.sqrt(days / 365);
}

export function ExpectedCone({ price, spot, nodes, now, source = "options" }: { price: { t: number; c: number }[]; spot: number; nodes: ConeNode[]; now: number; source?: "options" | "realised" }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hx, setHx] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  if (!nodes.length || price.length < 2) return <div className="h-full flex items-center justify-center text-[12px] text-txt-muted">Not enough data.</div>;

  const L = 8, R = 60, T = 12, B = 24;
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B);
  const histMs = Math.min(30 * DAY, now - price[0].t);
  const maxDays = nodes[nodes.length - 1].days;
  const hw = pw * 0.32, fw = pw - hw; // history takes ~a third, the cone the rest
  const X = (t: number) => (t <= now ? L + ((t - (now - histMs)) / histMs) * hw : L + hw + ((t - now) / (maxDays * DAY)) * fw);

  // Band samples (dense near now so the opening curve is smooth)
  const samples: { d: number; up: number; lo: number }[] = [];
  for (let i = 0; i <= 90; i++) {
    const d = maxDays * Math.pow(i / 90, 1.6);
    const s = coneSigma(nodes, d);
    samples.push({ d, up: spot * Math.exp(s), lo: spot * Math.exp(-s) });
  }
  const hist = price.filter((p) => p.t >= now - histMs);
  const ys = niceScale(Math.min(...hist.map((p) => p.c), samples[samples.length - 1].lo), Math.max(...hist.map((p) => p.c), samples[samples.length - 1].up));
  const Y = (v: number) => T + ph - ((v - ys.lo) / (ys.hi - ys.lo)) * ph;

  const upPath = samples.map((p, i) => `${i ? "L" : "M"}${X(now + p.d * DAY).toFixed(1)},${Y(p.up).toFixed(1)}`).join("");
  const loPath = samples.map((p, i) => `${i ? "L" : "M"}${X(now + p.d * DAY).toFixed(1)},${Y(p.lo).toFixed(1)}`).join("");
  const band = upPath + samples.slice().reverse().map((p) => `L${X(now + p.d * DAY).toFixed(1)},${Y(p.lo).toFixed(1)}`).join("") + "Z";
  const pricePath = hist.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)},${Y(p.c).toFixed(1)}`).join("") + `L${X(now).toFixed(1)},${Y(spot).toFixed(1)}`;

  // x labels: weekly dates on the history side, expiry dates on the cone side (no overlaps)
  const xl: { x: number; label: string; strong?: boolean }[] = [];
  const push = (x: number, label: string, strong?: boolean) => { if (!xl.some((q) => Math.abs(q.x - x) < 52)) xl.push({ x, label, strong }); };
  push(X(now), "now", true);
  for (const n of nodes) push(X(now + n.days * DAY), n.label);
  for (let t = now - 7 * DAY; t >= now - histMs + DAY; t -= 7 * DAY) push(X(t), fmtDate(t));

  // Hover: snap to the nearest node on the cone side, nearest candle on the history side
  const hovNode = hx != null && hx > X(now) ? nodes.reduce((b, n) => (Math.abs(X(now + n.days * DAY) - hx) < Math.abs(X(now + b.days * DAY) - hx) ? n : b), nodes[0]) : null;
  const hovPx = hx != null && hx <= X(now) ? hist.reduce((b, p) => (Math.abs(X(p.t) - hx) < Math.abs(X(b.t) - hx) ? p : b), hist[0]) : null;
  const last = nodes[nodes.length - 1];
  const lastS = coneSigma(nodes, last.days);

  return (
    <div ref={ref} className="relative h-full select-none" onMouseLeave={() => setHx(null)}
      onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHx(e.clientX - r.left); }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0">
          <defs>
            <linearGradient id={`${gid}-band`} x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor={BAND} stopOpacity={0.38} />
              <stop offset="100%" stopColor={BAND} stopOpacity={0.1} />
            </linearGradient>
            <linearGradient id={`${gid}-px`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#E4E4E7" stopOpacity={0.14} />
              <stop offset="100%" stopColor="#E4E4E7" stopOpacity={0} />
            </linearGradient>
          </defs>
          {ys.ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.05)" />
              <text x={L + pw + 6} y={Y(v) + 4} className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{fmtPx(v)}</text>
            </g>
          ))}
          {/* expiry guides */}
          {nodes.map((n) => <line key={n.days} x1={X(now + n.days * DAY)} x2={X(now + n.days * DAY)} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.04)" />)}
          <g className="mako-reveal" style={{ animationDelay: "250ms" }}>
            <path d={band} fill={`url(#${gid}-band)`} />
            <path d={upPath} fill="none" stroke={BAND} strokeWidth={1.6} strokeOpacity={0.9} />
            <path d={loPath} fill="none" stroke={BAND} strokeWidth={1.6} strokeOpacity={0.9} />
            <line x1={X(now)} x2={L + pw} y1={Y(spot)} y2={Y(spot)} stroke="rgba(255,255,255,0.25)" strokeDasharray="3 4" />
            {nodes.map((n) => {
              const s = coneSigma(nodes, n.days);
              return (
                <g key={n.days}>
                  <circle cx={X(now + n.days * DAY)} cy={Y(spot * Math.exp(s))} r={2.4} fill={BAND} />
                  <circle cx={X(now + n.days * DAY)} cy={Y(spot * Math.exp(-s))} r={2.4} fill={BAND} />
                </g>
              );
            })}
          </g>
          <g className="mako-reveal">
            <path d={`${pricePath}L${X(now).toFixed(1)},${T + ph}L${X(hist[0].t).toFixed(1)},${T + ph}Z`} fill={`url(#${gid}-px)`} />
            <path d={pricePath} fill="none" stroke="#E4E4E7" strokeWidth={1.7} strokeLinejoin="round" />
          </g>
          <line x1={X(now)} x2={X(now)} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />
          <circle cx={X(now)} cy={Y(spot)} r={8} fill="#E4E4E7" opacity={0.15} />
          <circle cx={X(now)} cy={Y(spot)} r={3.5} fill="#F4F4F5" />
          {/* range labels at the far edge */}
          <text x={L + pw - 4} y={Y(spot * Math.exp(lastS)) - 7} textAnchor="end" className="fill-[#D9C2FF]" fontSize={11.5} fontFamily="var(--font-mono, ui-monospace)">{fmtPx(spot * Math.exp(lastS))}</text>
          <text x={L + pw - 4} y={Y(spot * Math.exp(-lastS)) + 15} textAnchor="end" className="fill-[#D9C2FF]" fontSize={11.5} fontFamily="var(--font-mono, ui-monospace)">{fmtPx(spot * Math.exp(-lastS))}</text>
          {xl.map((t, i) => (
            <text key={i} x={t.x} y={h - 6} textAnchor={t.x - L < 24 ? "start" : L + pw - t.x < 24 ? "end" : "middle"} fontSize={11} fontFamily="var(--font-mono, ui-monospace)" className={t.strong ? "fill-[#D4D4D8]" : "fill-[#8A8A91]"}>{t.label}</text>
          ))}
          {hovNode && (() => {
            const x = X(now + hovNode.days * DAY), s = coneSigma(nodes, hovNode.days);
            return (
              <g>
                <line x1={x} x2={x} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.3)" />
                {[Y(spot * Math.exp(s)), Y(spot * Math.exp(-s))].map((y, i) => (
                  <g key={i}><circle cx={x} cy={y} r={9} fill={BAND} opacity={0.2} /><circle cx={x} cy={y} r={4} fill={BAND} stroke="#0B0B0E" strokeWidth={2} /></g>
                ))}
              </g>
            );
          })()}
          {hovPx && (
            <g>
              <line x1={X(hovPx.t)} x2={X(hovPx.t)} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.2)" />
              <circle cx={X(hovPx.t)} cy={Y(hovPx.c)} r={4} fill="#E4E4E7" stroke="#0B0B0E" strokeWidth={2} />
            </g>
          )}
        </svg>
      )}
      {hovNode && (() => {
        const s = coneSigma(nodes, hovNode.days);
        return (
          <div className="pointer-events-none absolute top-1 ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5] shadow-lg whitespace-nowrap" style={{ left: Math.max(4, Math.min((hx ?? 0) + 14, w - 190)) }}>
            <div className="text-txt-secondary">{hovNode.label} · {hovNode.days < 1 ? `${Math.round(hovNode.days * 24)}h` : `${Math.round(hovNode.days)}d`}</div>
            <div className="text-[#D9C2FF]">{fmtPx(spot * Math.exp(-s))} – {fmtPx(spot * Math.exp(s))}</div>
            <div className="text-txt-muted">±{(s * 100).toFixed(1)}% (1σ) · {source === "options" ? "IV" : "RV"} {(hovNode.sigma * 100).toFixed(1)}</div>
          </div>
        );
      })()}
      {hovPx && (
        <div className="pointer-events-none absolute top-1 ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5] shadow-lg whitespace-nowrap" style={{ left: Math.max(4, Math.min((hx ?? 0) + 14, w - 190)) }}>
          <div className="text-txt-secondary">{new Date(hovPx.t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}</div>
          <div className="text-txt-primary">{fmtPx(hovPx.c)}</div>
        </div>
      )}
    </div>
  );
}
