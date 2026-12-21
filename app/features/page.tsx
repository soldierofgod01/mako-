import type { Metadata } from "next"
import { SiteNav, SiteFoot, SiteClose } from "@/components/Site"
import PointerGlow from "@/components/PointerGlow"

export const metadata: Metadata = {
  title: "Features · Mako",
  description:
    "What's in Mako for every Hyperliquid perp: the range and flow read, order flow and liquidations on the chart, a screener with a positioning map, and six analytics views.",
}

// Same order as the homepage cards: Terminal read → Chart → Screener → Analytics.
// Only what Mako does that a normal charting app doesn't; no table-stakes features.
const TERMINAL = [
  { name: "Range regime", body: "The expected range for the next 4 hours, whether volatility is quiet or loud for that coin, and the odds each edge gets taken out." },
  { name: "Flow read", body: "Net buying or selling as a share of volume over 5m, 15m and 1h, and what open interest is doing with it." },
]

const CHART = ["Order book heatmap", "Liquidation map", "Liquidation heatmap", "Footprint", "Delta and CVD", "Large trades", "Absorption", "Volume profile", "VWAP bands", "Open interest regimes", "Funding", "Options levels"]

const SCREENER = [
  { name: "Every perp, one table", body: "Moves, open interest, funding and relative volume for 170+ coins, sorted however you want." },
  { name: "Positioning map", body: "Every coin plotted by its move against how the crowd is positioned, with the setups worth a look called out." },
]

const VIEWS = [
  {
    name: "Overview",
    body: "The coin at a glance, with a plain-English read under every chart.",
    points: ["Price, open interest, funding and volume", "Sharps vs donors: how the best and worst tracked wallets are leaning", "Return by session: Asia, Europe and US"],
  },
  {
    name: "Key levels",
    body: "Every level that matters, merged into one ranked list and drawn on a map.",
    points: ["Option strikes with the most gamma", "Where tracked wallets entered", "Liquidation clusters and 4h swing highs and lows", "Strength tag on every level"],
  },
  {
    name: "Market pulse",
    body: "Nine readings, each against the coin's own history, so you can see what's unusual today.",
    points: ["Momentum, volume and realised vol", "Open interest, funding and perp CVD", "Implied vs realised vol, skew and book depth", "Normal range marked on every chart"],
  },
  {
    name: "Volatility",
    body: "How far options expect price to travel, and how that compares to what it's actually doing.",
    points: ["Volatility surface across every expiry and delta, in 3D", "Expected range cone for each expiry", "IV vs realised, term structure and skew", "DVOL against its yearly range"],
  },
  {
    name: "Options",
    body: "Where options traders are positioned, and the levels that come out of it.",
    points: ["Call and put walls with ±1σ ranges", "Max pain for the next Friday expiry", "Gamma by strike and open interest by expiry", "Put/call ratio and what expires this week"],
  },
  {
    name: "Cost basis",
    body: "Where 11,000+ tracked wallets got in, and who is under water right now.",
    points: ["Entry clusters for longs and shorts", "Share of each side in loss", "When one wallet dominates a cluster"],
  },
]

export default function FeaturesPage() {
  return (
    <main>
      <PointerGlow />
      <SiteNav home={false} />

      <section className="fp-hero">
        <h1 className="h2 fp-title">What’s inside Mako</h1>
        <p className="sub">The read, the chart, the screener and the analytics, for every Hyperliquid perp.</p>
      </section>

      <section className="fp-sec" aria-labelledby="fp-t">
        <div className="fp-side">
          <h2 id="fp-t" className="fp-stitle">Terminal</h2>
          <p className="fp-sline">The read next to your chart, updated as the tape prints.</p>
        </div>
        <div className="fp-views">
          {TERMINAL.map((v) => (
            <article key={v.name} className="fp-view fp-small glow">
              <h3 className="fp-vname">{v.name}</h3>
              <p className="fp-vbody">{v.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="fp-sec" aria-labelledby="fp-c">
        <div className="fp-side">
          <h2 id="fp-c" className="fp-stitle">Chart</h2>
          <p className="fp-sline">Order flow, liquidity and positioning drawn on every Hyperliquid timeframe.</p>
        </div>
        <div className="fp-view fp-small glow">
          <ul className="fp-tags">
            {CHART.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="fp-sec" aria-labelledby="fp-s">
        <div className="fp-side">
          <h2 id="fp-s" className="fp-stitle">Screener</h2>
          <p className="fp-sline">Find the coin worth opening.</p>
        </div>
        <div className="fp-views">
          {SCREENER.map((v) => (
            <article key={v.name} className="fp-view fp-small glow">
              <h3 className="fp-vname">{v.name}</h3>
              <p className="fp-vbody">{v.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="fp-sec" aria-labelledby="fp-an">
        <div className="fp-side">
          <h2 id="fp-an" className="fp-stitle">Analytics</h2>
          <p className="fp-sline">Six views, each with a plain-English read of what the data is saying.</p>
        </div>
        <div className="fp-views">
          {VIEWS.map((v) => (
            <article key={v.name} className="fp-view glow">
              <h3 className="fp-vname">{v.name}</h3>
              <p className="fp-vbody">{v.body}</p>
              <ul className="fp-vpoints">
                {v.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <SiteClose />
      <SiteFoot />
    </main>
  )
}
