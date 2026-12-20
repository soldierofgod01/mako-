"use client"
import { useMemo, useRef } from "react"
import { PositioningMap } from "../app/positioning-map"
import type { ScreenerRow } from "../app/format"
import Fit from "./Fit"
import { usePlay, useProgress } from "./usePlay"
import SNAP from "@/lib/snap-map.json"

// Screener → Positioning map, the app's own component on a real snapshot (20 Dec 2026, 4h window).
// When the card lands every coin slides from where it sat 4 hours ago to where it is now.

type Raw = [string, number, number, number, number | null, number, number, number, number, number | null, number, number | null, number, number | null]

function rows(): ScreenerRow[] {
  return (SNAP.R as unknown as Raw[]).map(([coin, chg1h, chg4h, chg24h, oiChg4h, oiK, positioning, price, sharpsN, sharpsNet, donorsN, donorsNet, funding8h, relative]) => ({
    coin, symbol: coin, price, maxLeverage: 0, chg15m: null, chg1h, chg4h, chg24h, volume24h: 0, relVol: null,
    oiUsd: oiK * 1e3, oiChg1h: null, oiChg4h, oiChg24h: null, funding8h, fundingApr: funding8h * 3 * 365,
    sharpsNet, sharpsN, donorsNet, donorsN, divergence: null, relative, positioning,
    liqDistPct: null, liqUsd: null, liqSide: null, spark: [], vol1h: null, oiVolRatio: null,
  }))
}

export default function LiveMap({ landed }: { landed?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const play = usePlay(landed, box)
  const anim = useProgress(play, 1600)
  const R = useMemo(rows, [])
  const trails = useMemo(() => {
    const out: Record<string, { t: number; pos: number; px: number }[]> = {}
    for (const [c, v] of Object.entries(SNAP.T as unknown as Record<string, [number, number, number]>)) {
      out[c] = Array.from({ length: Math.max(1, v[2]) }, (_, i) => ({ t: i, pos: v[0], px: v[1] }))
    }
    return out
  }, [])
  return (
    <div ref={box} className="live-wrap" role="img" aria-label="Mako's Positioning map: every Hyperliquid perp's 4-hour price move against how tracked wallets are positioned, with the coins worth a look listed beside it">
      <Fit w={1320} h={620}>
        <div className="h-full flex">
          <PositioningMap rows={R} favs={[]} fund="8h" loading={false} error={false} emptyText="" onOpen={() => {}}
            sharpsShortShare={SNAP.sss} trails={trails} anim={play ? anim : 0} />
        </div>
      </Fit>
    </div>
  )
}
