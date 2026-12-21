import Dome from "@/components/Dome"
import Shot from "@/components/Shot"
import CoinWall from "@/components/CoinWall"
import Waitlist from "@/components/Waitlist"
import Features from "@/components/Features"
import Stats from "@/components/Stats"
import { SiteNav, SiteFoot, SiteClose } from "@/components/Site"
import Link from "next/link"
import PointerGlow from "@/components/PointerGlow"

export default function Home() {
  return (
    <main>
      <SiteNav />

      <section className="hero" id="top">
        <div className="hero-in">
          <h1 className="headline">
            The order flow terminal
            {" "}<br />
            that reads Hyperliquid for you
          </h1>
          <p className="sub">
            Every terminal shows you the data. Mako reads the flow, the funding and the crowd on Hyperliquid and tells you what it means.
          </p>
          <div id="join" className="join">
            <Waitlist id="email-hero" />
          </div>
          <p className="built">
            Built on
            <svg className="hl-mark" viewBox="2 5 20 14" aria-hidden="true">
              <path fill="currentColor" d="M21 11.937a9.4 9.4 0 0 1-.901 4.112c-.867 1.863-2.947 3.387-4.846 1.765-1.55-1.322-1.837-4.005-4.157-4.398-3.07-.361-3.145 3.092-5.15 3.482-2.236.44-2.978-3.206-2.945-4.862s.487-3.984 2.43-3.984c2.236 0 2.386 3.283 5.224 3.105 2.81-.186 2.86-3.602 4.696-5.064 1.585-1.264 3.448-.337 4.381 1.184.865 1.406 1.245 3.057 1.265 4.66z" />
            </svg>
            <strong>Hyperliquid</strong>
          </p>
        </div>
        <div className="dome-anchor">
          <Dome />
        </div>
        <div className="shot-wrap">
          <Shot />
        </div>
        <Stats />
      </section>

      <Features />

      <PointerGlow />
      <section className="more" aria-labelledby="more-title">
        <div className="more-in glow">
          <h2 id="more-title" className="h2">That’s four. There’s a lot more.</h2>
          <p className="sub sub-sm">Every tool in Mako, from the order book heatmap to a 3D volatility surface.</p>
          <ul className="more-tags">
            {["Liquidation map", "Order book heatmap", "Footprint", "Positioning map", "Options levels", "Volatility surface", "Key levels", "Cost basis"].map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <Link href="/features" className="more-btn">
            See all features
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </Link>
        </div>
      </section>

      <section className="markets" id="markets">
        <h2 className="h2">
          Every Hyperliquid perp,
          {" "}<br />
          read for you
        </h2>
        <p className="sub sub-sm">Majors, memes and the newest listings. Open any coin and see which side is pushing, where funding is leaning and how the crowd is positioned.</p>
        <CoinWall />
      </section>

      <SiteClose />

      <SiteFoot />
    </main>
  )
}
