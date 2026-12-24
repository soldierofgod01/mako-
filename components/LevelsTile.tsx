"use client"
import { CANDLES, CANDLES_T0, LEVELS, SPOT } from "@/components/btc-snapshot"
import { useBox } from "@/lib/chart"

const f = (v: number) => Math.round(v).toLocaleString("en-US")
const LO = 44100, HI = 50000
// Midnight in India, the same clock the 23 Dec label uses.
const DAYS = [21, 23].map((d) => ({ d, i: (Date.UTC(2026, 11, d) / 1000 - 19800 - CANDLES_T0) / 7200 - 0.5 }))

// The app's Key levels chart (Analytics) on a fixed BTC snapshot, cut down to four levels with room to read each one.
// Candles, not the app's line of closes: the 23 Dec high is a wick, and a line would never reach its own level.
export default function LevelsTile() {
  const { ref, w, h, seen } = useBox<HTMLDivElement>()
  const tight = w < 300
  const R = tight ? 78 : 164, T = 4, B = 36
  const pw = Math.max(1, w - R), ph = Math.max(1, h - T - B)
  const X = (i: number) => ((i + 0.5) / CANDLES.length) * pw
  const Y = (v: number) => T + ph - ((v - LO) / (HI - LO)) * ph
  const cw = Math.max(2, Math.round((pw / CANDLES.length) * 0.66))
  return (
    <div ref={ref} className="tool-live lv" data-seen={seen || undefined}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="BTC at 48,298 with its key levels: the 23 December high at 49,593 above; 91 million dollars of longs entered at 47,447 and shorts at 46,438 and 45,081 below">
          {LEVELS.map(([v]) => <line key={v} x1={0} x2={pw + 8} y1={Y(v)} y2={Y(v)} stroke="rgba(237,237,239,0.38)" strokeDasharray="3 4" />)}
          <g className="draw">
            {CANDLES.map(([o, hi, lo, c], i) => {
              const col = c >= o ? "#1fb880" : "#ef4444", x = Math.round(X(i))
              return <g key={i} fill={col}><rect x={x - 0.5} y={Y(hi)} width={1} height={Y(lo) - Y(hi)} /><rect x={x - cw / 2} y={Y(Math.max(o, c))} width={cw} height={Math.max(1, Math.abs(Y(o) - Y(c)))} /></g>
            })}
          </g>
          <rect x={pw + 12} y={Y(SPOT) - 12} width={62} height={24} rx={6} fill="#1fb880" />
          <text x={pw + 43} y={Y(SPOT) + 5} textAnchor="middle" fontSize={14} fontWeight={600} fill="#fff">{f(SPOT)}</text>
          {LEVELS.map(([v, why]) => (
            <g key={v}>
              <text x={pw + 18} y={Y(v) + (tight ? 5 : -1)} className="lv-px">{f(v)}</text>
              {!tight && <text x={pw + 18} y={Y(v) + 16} className="ax">{why}</text>}
            </g>
          ))}
          {DAYS.map(({ d, i }) => <text key={d} x={X(i)} y={h - 13} textAnchor="middle" className="ax">{d} Dec</text>)}
        </svg>
      )}
    </div>
  )
}
