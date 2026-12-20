import type { Metadata } from "next"
import { SiteNav, SiteFoot, SiteClose } from "@/components/Site"

export const metadata: Metadata = {
  title: "Features · Mako",
  description:
    "Everything in Mako: order flow, positioning, volatility and options, and a workspace built around Hyperliquid perps.",
}

type Feat = { name: string; body: string }
type Group = { id: string; title: string; line: string; items: Feat[] }

const GROUPS: Group[] = [
  {
    id: "order-flow",
    title: "Order flow",
    line: "Who is hitting the market, and where it gets absorbed.",
    items: [
      { name: "Delta and CVD", body: "Net aggressive buying minus selling on every candle, and its running total. Reset by session or over the last N bars." },
      { name: "Footprint", body: "Buy and sell volume at each price inside every candle." },
      { name: "Large trades", body: "Big market orders drawn as bubbles on the chart. Same-side prints that overlap merge into one." },
      { name: "Absorption", body: "Marks candles where heavy one-sided flow failed to move price." },
      { name: "Order book heatmap", body: "Resting liquidity over time, recorded every minute for the top 50 coins, with a magnifier to read exact sizes." },
      { name: "Volume profile and VWAP", body: "Visible-range and session profiles with POC and value area. VWAP by day, week or month with σ bands." },
      { name: "Bar statistics", body: "Volume, delta, delta % and CVD printed under each candle." },
    ],
  },
  {
    id: "positioning",
    title: "Positioning",
    line: "Where the crowd is, and where it gets forced out.",
    items: [
      { name: "Liquidation map", body: "Where 11,000+ tracked wallets get force-closed, clustered by price, with the nearest cluster on each side labelled." },
      { name: "Liquidation heatmap", body: "The liquidation map over the last 7 days, drawn behind the candles." },
      { name: "Open interest regimes", body: "OI candles, and who moved it: new longs, new shorts, short covering or long closing." },
      { name: "Funding", body: "The funding rate hourly, per 8h, per day or as APR, over 30 days." },
      { name: "Cost basis", body: "Where tracked wallets entered, in clusters, and how much of each side is under water." },
      { name: "Positioning map", body: "Every coin plotted by its move against how the crowd is positioned, with the setups worth a look called out." },
      { name: "Sharps vs donors", body: "How the most and least profitable tracked wallets are positioned on a coin." },
    ],
  },
  {
    id: "volatility",
    title: "Volatility and options",
    line: "How far price is expected to travel, and what options are pricing in.",
    items: [
      { name: "Range regime", body: "The expected range for the next 4 hours, whether volatility is quiet or loud for that coin, and the odds each edge gets taken out." },
      { name: "Flow read", body: "Net buying or selling as a share of volume over 5m, 15m and 1h, with what open interest is doing." },
      { name: "Options levels", body: "Call and put walls, today's and this week's ±1σ range, and max pain, drawn on the chart." },
      { name: "Volatility surface", body: "Implied vol across every expiry and delta, as a heatmap or a 3D surface you can turn." },
      { name: "Expected range cone", body: "The price range options are pricing in for each expiry, drawn forward from today." },
      { name: "IV vs realised", body: "DVOL and its yearly percentile, realised vol, skew and term structure." },
      { name: "Options positioning", body: "Put/call open interest, gamma by strike and open interest by expiry." },
    ],
  },
  {
    id: "workspace",
    title: "Your workspace",
    line: "Set it up once, and it follows you.",
    items: [
      { name: "Screener", body: "Every Hyperliquid perp in one table: price, moves, OI, funding, relative volume and a 24h chart. Sort, reorder and save favourites." },
      { name: "Chart", body: "Every Hyperliquid timeframe from 1m to 1M, six chart types, log and % scales, and older candles as you scroll back." },
      { name: "Technicals", body: "EMA, SMA, Bollinger Bands, Supertrend, anchored VWAP, RSI, MACD, ATR and Stochastic, each with full settings." },
      { name: "51 drawing tools", body: "Lines, fibs, pitchforks, patterns, long/short with position sizing, FRVP, anchored VWAP and more." },
      { name: "Setups", body: "Save a chart layout, switch between them with keys 1 to 9, and share one as a link." },
      { name: "Themes", body: "15 chart themes, or build and save your own." },
      { name: "Synced", body: "Settings, setups and drawings follow your account to any device." },
      { name: "Snapshots", body: "Download or copy a clean image of the chart, copy a link to it, or post it to X." },
    ],
  },
]

export default function FeaturesPage() {
  return (
    <main>
      <SiteNav home={false} />

      <section className="fp-hero">
        <h1 className="h2 fp-title">Everything in Mako</h1>
        <p className="sub">Order flow, positioning and volatility for every Hyperliquid perp, read for you.</p>
        <nav className="fp-jump" aria-label="Feature groups">
          {GROUPS.map((g) => (
            <a key={g.id} href={`#${g.id}`}>{g.title}</a>
          ))}
        </nav>
      </section>

      {GROUPS.map((g) => (
        <section key={g.id} id={g.id} className="fp-group">
          <div className="fp-head">
            <h2 className="fp-gtitle">{g.title}</h2>
            <p className="fp-gline">{g.line}</p>
          </div>
          <ul className="fp-list">
            {g.items.map((f) => (
              <li key={f.name} className="fp-item">
                <h3>{f.name}</h3>
                <p>{f.body}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <SiteClose />
      <SiteFoot />
    </main>
  )
}
