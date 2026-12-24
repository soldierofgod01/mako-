import Dome from "@/components/Dome"
import ReadCard from "@/components/ReadCard"
import More from "@/components/More"
import ChartSlider from "@/components/ChartSlider"
import CoinWall from "@/components/CoinWall"
import Waitlist from "@/components/Waitlist"
import Tour from "@/components/Tour"
import Stats from "@/components/Stats"
import { SiteNav, SiteEnd } from "@/components/Site"

export default function Home() {
  return (
    <main>
      <SiteNav />

      <section className="hero" id="top">
        <div className="hero-in">
          <h1 className="headline">
            The order flow terminal that reads the market for you
          </h1>
          <p className="sub">
            You already have the data. Mako tells you what it means: flow, positioning and volatility on every Hyperliquid perp, in plain English.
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
        <Dome />
        <div className="hero-card">
          <ReadCard />
        </div>
      </section>
      <Stats />

      <section className="flow wrap" aria-labelledby="flow-title">
        <h2 id="flow-title" className="h2">Read the flow, not just the price</h2>
        <p className="lede">Price tells you what happened. Order flow tells you why: who was aggressive, where size actually traded, and which levels the market is leaning on.</p>
        <ChartSlider />
      </section>

      <Tour />

      <More />

      <section className="markets" id="markets">
        <div className="wrap">
          <h2 className="h2">Every Hyperliquid perp, read for you</h2>
          <p className="lede">Majors, memes and the newest listings. Open any coin and see which side is pushing, where funding is leaning and how the crowd is positioned.</p>
        </div>
        <CoinWall />
      </section>

      <SiteEnd />
    </main>
  )
}
