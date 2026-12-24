// The app's Analytics Overview for BTC on real data, 17 to 24 Dec 2026 (fixed snapshot). Text is text; only the charts are images,
// drawn with the app's chart library and colours at the size they show here.
const UP = "#1fb880", DN = "#ef5350"
const PANELS: { id: string; name: string; value: React.ReactNode; note: string; tone?: string; alt: string; small?: boolean }[] = [
  { id: "price", name: "BTC price", value: "48,250", note: "+5.9% this week", tone: UP, alt: "BTC price over the week, ending near its high", small: true },
  { id: "oi", name: "Open interest", value: "$2.36b", note: "New longs behind the move", alt: "Open interest rising with price", small: true },
  { id: "funding", name: "Funding rate, APR", value: "+11.0%", note: "Longs paid 91% of the week", alt: "Funding mostly positive with short dips below zero" },
  { id: "volume", name: "Volume, 24h", value: "$2.04b", note: "Quiet, 0.7× the daily average", alt: "Hourly volume with a spike on 23 December" },
  { id: "sharps", name: "Sharps vs donors", value: "−66", note: "Sharps are much shorter", tone: DN, alt: "Sharps staying shorter than donors all week", small: true },
  { id: "session", name: "Return by session, 30 days", value: <span className="an-ses"><i style={{ color: "#4C8DFF" }}>US −9.1%</i><i style={{ color: "#B26BFF" }}>EU −9.0%</i><i style={{ color: "#F5B83D" }}>Asia −2.7%</i></span>, note: "", alt: "Cumulative return in US, European and Asian hours", small: true },
]

export default function AnalyticsBoard() {
  return (
    <div className="an">
      {PANELS.map((p) => (
        <figure key={p.id} data-small={p.small || undefined}>
          <figcaption>
            <span>{p.name}</span>
            <div><b>{p.value}</b>{p.note && <em style={p.tone ? { color: p.tone } : undefined}>{p.note}</em>}</div>
          </figcaption>
          <img src={`/an-${p.id}.webp`} alt={p.alt} width={336} height={196} loading="lazy" />
        </figure>
      ))}
    </div>
  )
}
