// The app's Analytics page (Overview) for BTC on real data, 17 to 24 Dec 2026, a fixed snapshot. Same header, cards, colours and
// hover as analytics-module.tsx. All text is text; the charts are images from the app's chart library at the size they show here;
// phones get their own, one chart per swipe.
const UP = "#1fb880", DN = "#ef4444", BLUE = "#4c8dff", VIOLET = "#b26bff", AMBER = "#f5b83d"
const VIEWS = ["Overview", "Key levels", "Market pulse", "Volatility", "Options", "Cost basis"]
const STATS: [string, string, boolean?][] = [["Price", "48,250"], ["24h", "+2.17%", true], ["Open interest", "$2.36b"], ["Funding APR", "+11.0%"], ["24h volume", "$2.04b"]]
const PANELS: { id: string; title: string; read: string; keys?: [string, string][]; note?: string }[] = [
  { id: "price", title: "BTC Price", read: "BTC +5.9% this week, near the top of its range.", note: "Range 44.1k–48.8k" },
  { id: "oi", title: "BTC Open Interest", read: "OI +11.0%, price +5.9%: new longs behind the move.", note: "Recorded by Mako" },
  { id: "funding", title: "BTC Funding Rate (APR)", read: "+11.0% APR now. Longs paid 91% of the time.", keys: [["Longs pay", UP], ["Shorts pay", DN]] },
  { id: "volume", title: "BTC Volume", read: "Last 24h $2.04b, 0.7× the daily average: quiet.", note: "Hourly, Hyperliquid" },
  { id: "sharps", title: "BTC Sharps vs Donors", read: "Divergence −66: sharps are shorter than donors.", keys: [["Sharps longer", UP], ["Sharps shorter", DN], ["vs market", VIOLET]] },
  { id: "session", title: "BTC Cumulative Return by Session", read: "US and Europe hours led the 30-day drop.", keys: [["US", BLUE], ["Europe", VIOLET], ["Asia", AMBER]] },
]

export default function AnalyticsBoard() {
  return (
    <div className="an">
      <div className="an-bar">
        <span className="an-coin"><img src="/coins/BTC.webp" alt="" width={22} height={22} />BTC<i>-PERP</i><svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg></span>
        <ul className="an-views" aria-label="Analytics views">{VIEWS.map((v, i) => <li key={v} data-on={i === 0 || undefined}>{v}</li>)}</ul>
        <span className="an-span" aria-hidden="true"><b>1W</b>1M</span>
        <dl className="an-stats">{STATS.map(([k, v, up]) => <div key={k}><dt>{k}</dt><dd style={up ? { color: UP } : undefined}>{v}</dd></div>)}</dl>
      </div>
      <div className="an-grid">
        {PANELS.map((p) => (
          <figure key={p.id}>
            <h3>{p.title}</h3>
            <picture><source media="(max-width: 640px)" srcSet={`/an-${p.id}-m.webp`} /><img src={`/an-${p.id}.webp`} alt={`${p.title} chart`} width={460} height={212} loading="lazy" /></picture>
            <figcaption>{p.read}</figcaption>
            <div className="an-key">{p.keys?.map(([n, c]) => <span key={n}><i style={{ background: c }} />{n}</span>)}{p.note && <small>{p.note}</small>}</div>
          </figure>
        ))}
      </div>
    </div>
  )
}
