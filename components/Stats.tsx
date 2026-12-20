// Numbers band under the hero screenshot. Every figure is checked against
// Mako's database / app code before it goes here (see changelog, 20 Dec).
const STATS = [
  { n: "170+", label: "Hyperliquid perps read" },
  { n: "11,000+", label: "Wallets tracked" },
  { n: "25+", label: "Chart indicators" },
  { n: "24/7", label: "Order flow recorded" },
]

export default function Stats() {
  return (
    <section className="stats" aria-label="Mako in numbers">
      <dl className="stats-in">
        {STATS.map((s) => (
          <div key={s.label} className="stat">
            <dt className="stat-label">{s.label}</dt>
            <dd className="stat-n">{s.n}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
