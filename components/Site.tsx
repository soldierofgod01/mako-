import Waitlist from "@/components/Waitlist"

export const DISCORD = "https://discord.gg/mRQn7WWSG"
export const DiscordMark = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
  </svg>
)

export function SiteNav({ home = true }: { home?: boolean }) {
  return (
      <header className="nav">
        <div className="nav-in">
          <a href={home ? "#top" : "/"} className="brand" aria-label="Mako home">
            <img src="/mako-star.webp" alt="" width={34} height={34} />
            <span className="wordmark">MAKO</span>
          </a>
          <div className="nav-right">
            <a href="/features" className="nav-login nav-feat">Features</a>
            <a href={DISCORD} className="nav-icon" target="_blank" rel="noopener noreferrer" aria-label="Join the Mako Discord" title="Discord">
              <DiscordMark size={20} />
            </a>
            <a href="https://app.makoapp.xyz" className="nav-login">Log in</a>
            <a href={home ? "#join" : "#join-close"} className="nav-cta">Join the waitlist</a>
          </div>
        </div>
      </header>
  )
}

export function SiteClose() {
  return (
      <section className="close" id="join-close" aria-labelledby="close-title">
        <div className="close-in">
          <h2 id="close-title" className="close-title">Read the market before you trade it</h2>
          <div className="close-side">
            <p className="sec-body">Mako is in private beta. Join the waitlist and we’ll email you when your spot opens.</p>
            <Waitlist id="email-close" />
            <a href={DISCORD} className="close-alt" target="_blank" rel="noopener noreferrer">
              <DiscordMark size={16} />
              Or come say hi in the Discord
            </a>
          </div>
        </div>
      </section>
  )
}

export function SiteFoot() {
  return (
      <footer className="foot">
        <div className="foot-in">
          <span className="brand">
            <img src="/mako-star.webp" alt="" width={24} height={24} />
            <span className="wordmark">MAKO</span>
          </span>
          <p>Market information, not financial advice. Trading perpetuals carries a high risk of loss.</p>
          <div className="foot-right">
            <a href={DISCORD} className="foot-link" target="_blank" rel="noopener noreferrer">
              <DiscordMark size={16} />
              Discord
            </a>
            <span>© {new Date().getFullYear()} Mako</span>
          </div>
        </div>
      </footer>
  )
}
