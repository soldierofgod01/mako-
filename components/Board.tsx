"use client"
import { FALLBACK, useMarkets } from "./useMarkets"

// The whole Hyperliquid perp list, biggest 24h volume first, straight from Hyperliquid.
// Every market is on the page, so "every perp" is something you can check rather than a claim.
export default function Board() {
  const live = useMarkets()
  const list = live && live.length >= 24 ? [...live].sort((a, b) => b.volume - a.volume) : FALLBACK
  return (
    <>
    <ul className="board" aria-label="Hyperliquid perps by 24h volume, with 24h change">
      {list.map((m) => (
        <li key={m.name} className="board-cell">
          <span className="board-name">{m.name}</span>
          {m.volume > 0 && (
            <span className={m.change >= 0 ? "board-chg up" : "board-chg down"}>
              {m.change >= 0 ? "+" : "−"}{Math.abs(m.change * 100).toFixed(1)}%
            </span>
          )}
        </li>
      ))}
    </ul>
    {list.length > 40 && <p className="board-more">and {list.length - 40} more</p>}
    </>
  )
}
