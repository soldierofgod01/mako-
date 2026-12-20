// "Everything inside": the full inventory the four feature cards can't show.
const GROUPS = [
  {
    title: "Order flow",
    line: "Who is hitting the market, and where it gets absorbed.",
    items: [
      ["Delta and CVD", "net aggressive buying vs selling"],
      ["Footprint", "buy × sell volume at each price"],
      ["Large trades", "big market orders as bubbles"],
      ["Absorption", "heavy flow that failed to move price"],
      ["Order book heatmap", "resting size over time, history on the top 50 coins"],
      ["Volume profile and VWAP", "POC, value area, σ bands"],
    ],
  },
  {
    title: "Positioning",
    line: "Where the crowd is, and where it gets forced out.",
    items: [
      ["Liquidation map", "from 11,000+ tracked wallets"],
      ["Liquidation heatmap", "the map over the last 7 days"],
      ["Open interest regimes", "new longs, new shorts, covering, closing"],
      ["Funding", "hourly, 8h, daily or APR"],
      ["Cost basis", "where tracked wallets entered"],
      ["Positioning map", "every coin's crowd vs its move"],
    ],
  },
  {
    title: "Volatility and options",
    line: "How far price is expected to travel, and what options are pricing.",
    items: [
      ["Range regime", "expected next-4h range and whether it's quiet or loud"],
      ["Options levels", "call and put walls, ±1σ ranges, max pain"],
      ["Volatility surface", "IV across every expiry and strike, in 3D"],
      ["IV vs realised", "DVOL, skew and term structure"],
      ["Gamma strikes", "the strikes with the most gamma near price"],
    ],
  },
  {
    title: "Your workspace",
    line: "Built to be set up once and used every day.",
    items: [
      ["Screener", "every perp, sortable, with favourites"],
      ["50+ drawing tools", "fibs, FRVP, long/short, patterns"],
      ["Setups", "save chart layouts, switch with keys 1 to 9"],
      ["15 chart themes", "or build your own"],
      ["Synced", "settings and drawings follow your account"],
      ["Snapshots", "share a chart as an image or a link"],
    ],
  },
]

export default function Inside() {
  return (
    <section className="inside" id="inside">
      <h2 className="h2">Everything inside</h2>
      <p className="sub sub-sm">Four views on the cards above. This is the rest of it.</p>
      <div className="inside-grid">
        {GROUPS.map((g) => (
          <article key={g.title} className="icard">
            <h3 className="icard-title">{g.title}</h3>
            <p className="icard-line">{g.line}</p>
            <ul className="icard-list">
              {g.items.map(([k, v]) => (
                <li key={k}>
                  <strong>{k}</strong>
                  <span>{v}</span>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  )
}
