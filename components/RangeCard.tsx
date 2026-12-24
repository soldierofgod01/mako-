// The Terminal's range card as real text, so it stays sharp at any size.
// Layout from the app (components/bias/regime-card.tsx); values are the BTC read in public/terminal.webp.
// Everything is in em: the card scales with its own font-size.
export default function RangeCard() {
  return (
    <div className="rc" role="img" aria-label="Mako range card for BTC reading Breakout likely: about 1.4% expected range over the next 4 hours, usual 1.5%. Volatility is low for this coin.">
      <div className="rc-row">
        <div>
          <div className="rc-l">Next 4h · range</div>
          <div className="rc-big">Breakout likely</div>
        </div>
        <div className="rc-r">
          <div className="rc-big">≈1.4%</div>
          <div className="rc-l">expected range</div>
          <div className="rc-m">usual ≈ 1.5%</div>
        </div>
      </div>
      <p className="rc-run">Runs ≥ ½ range past an edge: <b>49%</b> · usual 37%</p>
      <p className="rc-line">Volatility is low for this coin. Edges usually get taken out, and breaks tend to run.</p>
      <div className="rc-row rc-m rc-top"><span>4h low · <b>41%</b> taken</span><span><b>37%</b> taken · 4h high</span></div>
      <div className="rc-bar"><i style={{ left: "52.4%" }} /></div>
      <div className="rc-row rc-px"><span>59,563</span><span className="rc-mut">1.57% wide</span><span>60,508</span></div>
      <div className="rc-tiles">
        <div className="rc-tile"><div className="rc-l">An edge taken out</div>71% · usual 72%</div>
        <div className="rc-tile"><div className="rc-l">Recent vol</div>quiet · 28th pct</div>
      </div>
      <div className="rc-tile rc-row">
        <div><div className="rc-l">Next 1h · range</div>Breakout likely</div>
        <div className="rc-r"><div>≈0.61% <span className="rc-sec">expected</span></div><div className="rc-sec">59,750 – 60,132</div></div>
      </div>
    </div>
  )
}
