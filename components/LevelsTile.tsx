"use client"
import { HOURLY, LEVELS, SPOT } from "@/components/btc-snapshot"
import { useBox } from "@/lib/chart"

const f = (v: number) => Math.round(v).toLocaleString("en-US")
const LINE = HOURLY
const LO = 44300, HI = 50400

// The app's Key levels chart (Analytics) on a fixed BTC snapshot, cut down to four levels with room to read each one.
export default function LevelsTile() {
  const { ref, w, h, seen } = useBox<HTMLDivElement>()
  const tight = w < 300
  const R = tight ? 78 : 164, T = 4, B = 36
  const pw = Math.max(1, w - R), ph = Math.max(1, h - T - B)
  const X = (i: number) => (i / (LINE.length - 1)) * pw
  const Y = (v: number) => T + ph - ((v - LO) / (HI - LO)) * ph
  const line = LINE.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join("")
  return (
    <div ref={ref} className="tool-live lv" data-seen={seen || undefined}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="BTC at 48,298 with its key levels: 40 million dollars of options gamma at 50,000 above; 91 million dollars of longs entered at 47,447, and shorts at 46,438 and 45,081 below">
          <defs><linearGradient id="lv-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#7C9CD6" stopOpacity="0.24" /><stop offset="1" stopColor="#7C9CD6" stopOpacity="0" /></linearGradient></defs>
          {LEVELS.map(([v]) => <line key={v} x1={0} x2={pw + 8} y1={Y(v)} y2={Y(v)} stroke="rgba(237,237,239,0.38)" strokeDasharray="3 4" />)}
          <g className="draw">
            <path d={`${line}L${pw},${h - B + 6}L0,${h - B + 6}Z`} fill="url(#lv-fill)" />
            <path d={line} fill="none" stroke="#7C9CD6" strokeWidth={2.2} strokeLinejoin="round" />
          </g>
          <circle cx={pw} cy={Y(SPOT)} r={4} fill="#7C9CD6" />
          <rect x={pw + 12} y={Y(SPOT) - 12} width={62} height={24} rx={6} fill="#7C9CD6" />
          <text x={pw + 43} y={Y(SPOT) + 5} textAnchor="middle" fontSize={14} fontWeight={600} fill="#fff">{f(SPOT)}</text>
          {LEVELS.map(([v, why]) => (
            <g key={v}>
              <text x={pw + 18} y={Y(v) + (tight ? 5 : -1)} className="lv-px">{f(v)}</text>
              {!tight && <text x={pw + 18} y={Y(v) + 16} className="ax">{why}</text>}
            </g>
          ))}
          {[[30.5, 22], [78.5, 24]].map(([i, d]) => <text key={d} x={X(i)} y={h - 13} textAnchor="middle" className="ax">{d} Dec</text>)}
        </svg>
      )}
    </div>
  )
}
