import type { Metadata, Viewport } from "next"
import { Analytics } from "@vercel/analytics/react"
import "@fontsource-variable/inter"
import "@fontsource-variable/inter-tight"
import "@fontsource-variable/jetbrains-mono"
import "@fontsource/barlow-condensed/700.css"
import "./globals.css"

export const metadata: Metadata = {
  title: "Mako: the order flow terminal that reads the market for you",
  description:
    "You already have the data. Mako tells you what it means, from flow and positioning to volatility, on every Hyperliquid perp. Join the waitlist.",
  icons: { icon: "/mako-star.webp" },
}

export const viewport: Viewport = { themeColor: "#FAFAF9" }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}<Analytics /></body>
    </html>
  )
}
