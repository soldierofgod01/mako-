import Link from "next/link"

// Four tools the page hasn't shown yet. Set `img` (a dark app screenshot in public/) to fill a tile;
// until then it shows a placeholder.
const TOOLS: { name: string; line: string; img?: string }[] = [
  { name: "Order book heatmap", line: "Where size is sitting, and whether it stays there." },
  { name: "3D volatility surface", line: "What options are pricing in, across every expiry." },
  { name: "Options walls", line: "The strikes carrying the most gamma." },
  { name: "Liquidation map", line: "Where 11,000+ tracked wallets get liquidated." },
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
            {t.img ? <img src={t.img} alt="" loading="lazy" /> : <span className="tool-todo">Screenshot goes here</span>}
          </article>
        ))}
      </div>
    </section>
  )
}
