import Link from "next/link"

import LevelsTile from "@/components/LevelsTile"
import PositionTile from "@/components/PositionTile"
import SurfaceTile from "@/components/SurfaceTile"

// Four tools the page hasn't shown yet. Only the heatmap is an image; the rest are the real thing on fixed snapshots.
const TOOLS: { name: string; line: string; view: React.ReactNode }[] = [
  // BTC 15m, 23 Dec 2026, drawn with the app's own heatmap layer from recorded data.
  { name: "Liquidation heatmap", line: "Where 11,000+ tracked wallets get liquidated.", view: <img src="/t-liq.webp" alt="BTC falling into a bright liquidation band at 46,200 and bouncing" width={701} height={312} loading="lazy" /> },
  { name: "3D volatility surface", line: "What options are pricing in, across every expiry.", view: <SurfaceTile /> },
  { name: "Key levels", line: "Where price is likely to react, and why.", view: <LevelsTile /> },
  { name: "Positioning map", line: "Who’s long and who’s short, on every coin at once.", view: <PositionTile /> },
]

export default function More() {
  return (
    <section className="more wrap" aria-labelledby="more-title">
      <div className="more-head">
        <h2 id="more-title" className="h2">There’s a lot more inside</h2>
        <Link href="/features" className="more-btn">See all features</Link>
      </div>
      <div className="more-grid">
        {TOOLS.map((t) => (
          <article key={t.name} className="tool">
            <div className="tool-copy"><h3>{t.name}</h3><p>{t.line}</p></div>
            {t.view}
          </article>
        ))}
      </div>
    </section>
  )
}
