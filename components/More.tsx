import LevelsTile from "@/components/LevelsTile"
import RangeTile from "@/components/RangeTile"
import SurfaceTile from "@/components/SurfaceTile"
import Tilt from "@/components/Tilt"

// On phones they sit in one row you swipe; the 3D surface goes last there, because dragging it turns it instead.
// Four tools the page hasn't shown yet. Only the heatmap is an image; the rest are the app's own charts, fixed. Paid ones use sample numbers.
const TOOLS: { name: string; line: string; view: React.ReactNode; sample?: boolean }[] = [
  // BTC 15m, 23 Dec 2026, drawn with the app's own heatmap layer from recorded data.
  { name: "Liquidation heatmap", line: "Where 11,000+ tracked wallets get liquidated.", view: <img src="/t-liq.webp" alt="BTC falling into a bright liquidation band at 46,200 and bouncing" width={701} height={312} loading="lazy" /> },
  { name: "3D volatility surface", line: "Implied volatility at every strike and expiry.", view: <SurfaceTile />, sample: true },
  { name: "Key levels", line: "Where traders got in and options sit.", view: <LevelsTile /> },
  { name: "Expected range", line: "The range options are pricing in, date by date.", view: <RangeTile />, sample: true },
]

export default function More() {
  return (
    <section className="more wrap" aria-labelledby="more-title">
      <h2 id="more-title" className="h2">There’s a lot more inside</h2>
      <div className="more-grid">
        {TOOLS.map((t) => (
          <Tilt key={t.name} className={t.name.startsWith("3D") ? "tool tool-last" : "tool"}>
            <div className="tool-card">
              <div className="tool-view">{t.view}</div>
              <div className="tool-copy"><h3>{t.name}{t.sample && <small>Sample data</small>}</h3><p>{t.line}</p></div>
            </div>
          </Tilt>
        ))}
      </div>
    </section>
  )
}
