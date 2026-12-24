// The nearest levels in the app's Key levels view for BTC, 24 Dec 2026, 17:03 IST (a fixed snapshot).
const LEVELS: { px: string; away: string; why: string; more: string; force: 1 | 2 | 3; up: boolean }[] = [
  { px: "50,000", away: "+3.6%", why: "Options", more: "$39.4M gamma", force: 1, up: true },
  { px: "49,593", away: "+2.8%", why: "Swing high", more: "23 Dec", force: 1, up: true },
  { px: "48,000", away: "−0.5%", why: "Options", more: "$22.7M gamma", force: 1, up: false },
  { px: "47,423", away: "−1.7%", why: "Long entries", more: "$98.1M", force: 2, up: false },
  { px: "46,430", away: "−3.8%", why: "Short entries", more: "$116.0M", force: 2, up: false },
]

export default function LevelsTile() {
  const row = (l: (typeof LEVELS)[number]) => (
    <li key={l.px}>
      <i className={l.up ? "lv-up" : "lv-dn"} />
      <b>{l.px}</b>
      <span>{l.why} <small>{l.more}</small></span>
      <em>{l.away}</em>
      <u role="img" aria-label={["", "weak", "medium", "strong"][l.force]}>{[1, 2, 3].map((n) => <s key={n} data-on={n <= l.force || undefined} />)}</u>
    </li>
  )
  return (
    <ul className="tool-live lv">
      {LEVELS.filter((l) => l.up).map(row)}
      <li className="lv-now"><b>48,263</b><span>BTC now</span></li>
      {LEVELS.filter((l) => !l.up).map(row)}
    </ul>
  )
}
