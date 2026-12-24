// The Terminal's flow card as real text, so it stays sharp at any size.
// Layout and values from the app's card in public/terminal.webp (BTC). Everything is in em.
const WINDOWS = [
  { t: "5m", v: "+58%", read: "Net buying", up: true },
  { t: "15m", v: "+12%", read: "Net buying", up: true, on: true },
  { t: "1h", v: "−7%", read: "Balanced" },
]

export default function FlowCard() {
  return (
    <div className="rc rc-flow" role="img" aria-label="Mako flow card for BTC reading Buyers aggressing: 1.22 million dollars net bought over the last 15 minutes, 12% of volume. Open interest is building while price goes nowhere.">
      <div className="rc-row">
        <div>
          <div className="rc-l">Flow · last 15m</div>
          <div className="rc-big">Buyers aggressing</div>
        </div>
        <div className="rc-r">
          <div className="rc-big rc-up">+$1.22M</div>
          <div className="rc-m">12% of volume net buy</div>
        </div>
      </div>
      <div className="rc-bar"><i style={{ left: "64.5%" }} /></div>
      <div className="rc-row rc-m"><span>Sellers</span><span>Balanced</span><span>Buyers</span></div>
      <p className="rc-line">OI is building while price goes nowhere — positions loading up, direction unresolved.</p>
      <div className="rc-wins">
        {WINDOWS.map((w) => (
          <div key={w.t} className="rc-tile" data-on={w.on || undefined}>
            <div className="rc-l">{w.t}</div>
            <div className={w.up ? "rc-v rc-up" : "rc-v"}>{w.v}</div>
            {w.read}
          </div>
        ))}
      </div>
    </div>
  )
}
