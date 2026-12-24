"use client"
import { HOURLY, LEVELS, SPOT } from "@/components/btc-snapshot"
import { niceScale, useBox } from "@/lib/chart"

const f = (v: number) => Math.round(v).toLocaleString("en-US")
const DAY0 = 18 // the series starts 17 Dec 12:00 UTC

// The app's Key levels view (Analytics) on a fixed BTC snapshot: summary cards, then price with its levels.
export default function LevelsTile() {
  const { ref, w, h, seen } = useBox<HTMLDivElement>()
  const L = 26, R = 62, T = 10, B = 28
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B)
  const ys = niceScale(Math.min(...LEVELS, ...HOURLY), Math.max(...LEVELS, ...HOURLY), 4)
  const lo = Math.min(...HOURLY, ...LEVELS) - 300, hi = Math.max(...LEVELS) + 350
  const X = (i: number) => L + (i / (HOURLY.length - 1)) * pw
  const Y = (v: number) => T + ph - ((v - lo) / (hi - lo)) * ph
  const line = HOURLY.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join("")
  // Axis tags keep 20px apart, like the app's.
  const tags = [...LEVELS.map((v) => ({ v, now: false })), { v: SPOT, now: true }].sort((a, b) => b.v - a.v).map((t) => ({ ...t, y: Y(t.v) }))
  for (let k = 0; k < 30; k++) for (let i = 1; i < tags.length; i++) {
    const gap = 20 - (tags[i].y - tags[i - 1].y)
    if (gap > 0) { tags[i].y += gap / 2; tags[i - 1].y -= gap / 2 }
  }
  const over = Math.max(0, tags[tags.length - 1].y - (h - B - 6))
  if (over) for (let i = tags.length - 1, y = h - B - 6; i >= 0 && tags[i].y > y; i--, y -= 20) tags[i].y = y
  return (
    <div className="tool-live lv">
      <dl className="lv-cards">
        <div><dt>Nearest resistance</dt><dd>49,593 <span>+2.68%</span></dd></div>
        <div><dt>Nearest support</dt><dd>48,000 <span>−0.62%</span></dd></div>
      </dl>
      <div ref={ref} className="lv-chart" data-seen={seen || undefined}>
        {w > 0 && (
          <svg width={w} height={h} role="img" aria-label="BTC price over 7 days with its key levels: 49,593 above price; 48,000, 47,447, 46,438, 45,081 and 44,473 below">
            <defs><linearGradient id="lv-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#7C9CD6" stopOpacity="0.2" /><stop offset="1" stopColor="#7C9CD6" stopOpacity="0" /></linearGradient></defs>
            {ys.ticks.filter((v) => v > lo && v < hi && tags.every((t) => Math.abs(t.y - Y(v)) > 17)).map((v) => <text key={v} x={w - 11} y={Y(v) + 4} textAnchor="end" className="ax">{f(v)}</text>)}
            {LEVELS.map((v) => <line key={v} x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke="rgba(237,237,239,0.42)" strokeDasharray="2 3" />)}
            <g className="draw">
              <path d={`${line}L${L + pw},${h - B}L${L},${h - B}Z`} fill="url(#lv-fill)" />
              <path d={line} fill="none" stroke="#7C9CD6" strokeWidth={2} strokeLinejoin="round" />
            </g>
            {tags.map((t) => (
              <g key={t.v} transform={`translate(${L + pw + 6},${t.y})`}>
                <rect y={-9} width={R - 14} height={18} rx={3} fill={t.now ? "#7C9CD6" : "#26262c"} />
                <text x={(R - 14) / 2} y={4} textAnchor="middle" fontSize={11.5} fontWeight={t.now ? 600 : 500} fill={t.now ? "#fff" : "#dcdce0"}>{f(t.v)}</text>
              </g>
            ))}
            {[0, 2, 4, 6].map((d) => <text key={d} x={X(12 + d * 24)} y={h - 9} textAnchor="middle" className="ax">{DAY0 + d} Dec</text>)}
          </svg>
        )}
      </div>
    </div>
  )
}
