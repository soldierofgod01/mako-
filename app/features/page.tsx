import type { Metadata } from "next"
import { SiteNav, SiteFoot, SiteClose } from "@/components/Site"
import PointerGlow from "@/components/PointerGlow"

export const metadata: Metadata = {
  title: "Features · Mako",
  description:
    "Mako's analytics for every Hyperliquid perp: overview, key levels, market pulse, volatility, options and trader cost basis, each with a plain-English read.",
}

// Analytics gets the room. Everything else is a short line and a list of names.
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

const SHORT = [
  {
    title: "On the chart",
    line: "Order flow and positioning drawn on every Hyperliquid timeframe.",
    tags: ["Order book heatmap", "Liquidation map", "Liquidation heatmap", "Footprint", "Delta and CVD", "Large trades", "Absorption", "Volume profile", "VWAP", "Open interest regimes", "Funding", "Options levels", "9 technicals", "51 drawing tools"],
  },
  {
    title: "In the Terminal",
    line: "The read next to your chart.",
    tags: ["Next 4h range", "Breakout odds per edge", "Net buying or selling", "Order book with imbalance"],
  },
  {
    title: "Screener",
    line: "Every perp in one table, or on one map.",
    tags: ["Price, OI and funding moves", "Relative volume", "Positioning map", "Favourites"],
  },
  {
    title: "Your workspace",
    line: "Set it up once and it follows you.",
    tags: ["Setups on keys 1 to 9", "15 chart themes", "Synced to your account", "Chart snapshots"],
  },
]

export default function FeaturesPage() {
  return (
    <main>
      <PointerGlow />
      <SiteNav home={false} />

      <section className="fp-hero">
        <h1 className="h2 fp-title">Analytics that read the market</h1>
        <p className="sub">Six views for every Hyperliquid perp. Each one tells you what the chart is saying, not just what it shows.</p>
      </section>

      <section className="fp-sec" aria-labelledby="fp-an">
        <div className="fp-side">
          <h2 id="fp-an" className="fp-stitle">Analytics</h2>
          <p className="fp-sline">The main event. Six views, each with a plain-English read of what the data is saying.</p>
        </div>
        <div className="fp-views">
        {VIEWS.map((v) => (
          <article key={v.name} className="fp-view glow">
            <h2 className="fp-vname">{v.name}</h2>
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

      <section className="fp-sec" aria-labelledby="fp-more-title">
        <div className="fp-side">
          <h2 id="fp-more-title" className="fp-stitle">Also inside</h2>
          <p className="fp-sline">The chart, the Terminal, the Screener and your setup.</p>
        </div>
        <div className="fp-rows glow">
          {SHORT.map((g) => (
            <div key={g.title} className="fp-row">
              <div>
                <h3 className="fp-rtitle">{g.title}</h3>
                <p className="fp-rline">{g.line}</p>
              </div>
              <ul className="fp-tags">
                {g.tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <SiteClose />
      <SiteFoot />
    </main>
  )
}
