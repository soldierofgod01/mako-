import type { Metadata, Viewport } from "next"
import "@fontsource-variable/inter"
import "@fontsource-variable/inter-tight"
import "@fontsource-variable/jetbrains-mono"
import "@fontsource/barlow-condensed/700.css"
import "./globals.css"

export const metadata: Metadata = {
  title: "Mako: the order flow terminal that reads the market for you",
  description:
    "You already have the data. Mako tells you what it means: flow, positioning and volatility on every Hyperliquid perp, in plain English. Join the waitlist.",
  icons: { icon: "/mako-star.webp" },
}

export const viewport: Viewport = { themeColor: "#FAFAF9" }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
