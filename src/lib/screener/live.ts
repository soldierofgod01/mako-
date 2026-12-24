"use client";
// Live prices for the Screener: Hyperliquid's activeAssetCtx stream, one
// subscription per coin (about one message a second each). Rows read their own
// coin, so a tick re-renders one row and not the table. Without the feed the
// table simply shows its 30-second data.
import { useEffect, useSyncExternalStore } from "react";
import type { ScreenerRow } from "./build";

interface LiveCtx { px: number; volume24h: number; oiUsd: number; fundingHourly: number }

const WS_URL = "wss://api.hyperliquid.xyz/ws";
/** No message for this long means the socket is dead even if it says it's open. */
const SILENT_MS = 20_000;
const FLUSH_MS = 250;

const ctxs = new Map<string, LiveCtx>();
const listeners = new Map<string, Set<() => void>>();
const notify = (coin: string) => listeners.get(coin)?.forEach((l) => l());

export function useLiveFeed(coins: string[], on: boolean) {
  const key = [...coins].sort().join(",");
  useEffect(() => {
    if (!on || !key || typeof WebSocket === "undefined") return;
    const list = key.split(",");
    let ws: WebSocket | null = null;
    let dead = false;
    let attempt = 0;
    let lastMsg = 0;
    let retry = 0;
    let flushTimer = 0;
    const dirty = new Set<string>();

    const clear = () => { const had = [...ctxs.keys()]; ctxs.clear(); had.forEach(notify); };
    const flush = () => { flushTimer = 0; const d = [...dirty]; dirty.clear(); d.forEach(notify); };
    const connect = () => {
      if (dead || document.hidden) return;
      window.clearTimeout(retry);
      const s = new WebSocket(WS_URL);
      ws = s;
      lastMsg = Date.now();
      s.onopen = () => { for (const coin of list) s.send(JSON.stringify({ method: "subscribe", subscription: { type: "activeAssetCtx", coin } })); };
      s.onmessage = (e) => {
        lastMsg = Date.now();
        let m: { channel?: string; data?: { coin?: string; ctx?: Record<string, string> } };
        try { m = JSON.parse(e.data as string); } catch { return; }
        const c = m.data?.ctx;
        const coin = m.data?.coin;
        if (m.channel !== "activeAssetCtx" || !c || !coin) return;
        const px = Number(c.markPx);
        if (!(px > 0)) return;
        attempt = 0;
        ctxs.set(coin, { px, volume24h: Number(c.dayNtlVlm), oiUsd: Number(c.openInterest) * px, fundingHourly: Number(c.funding) });
        dirty.add(coin);
        if (!flushTimer) flushTimer = window.setTimeout(flush, FLUSH_MS);
      };
      s.onclose = () => {
        if (dead || ws !== s) return;
        ws = null;
        clear();
        retry = window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt++));
      };
    };
    const stop = () => { const s = ws; ws = null; s?.close(); window.clearTimeout(retry); };
    // A hidden tab doesn't need ticks.
    const onVisible = () => { if (document.hidden) { stop(); clear(); } else if (!ws) connect(); };
    const watchdog = window.setInterval(() => { if (ws && Date.now() - lastMsg > SILENT_MS) { stop(); clear(); connect(); } }, 5_000);
    document.addEventListener("visibilitychange", onVisible);
    connect();
    return () => {
      dead = true;
      stop();
      window.clearTimeout(flushTimer);
      window.clearInterval(watchdog);
      document.removeEventListener("visibilitychange", onVisible);
      ctxs.clear();
    };
  }, [key, on]);
}

function useLiveCtx(coin: string) {
  return useSyncExternalStore(
    (l) => {
      let set = listeners.get(coin);
      if (!set) listeners.set(coin, (set = new Set()));
      set.add(l);
      return () => { set.delete(l); if (!set.size) listeners.delete(coin); };
    },
    () => ctxs.get(coin) ?? null,
    () => null,
  );
}

/** The row with its live fields swapped in. Changes are re-based on the price each window started from. */
export function useLiveRow(r: ScreenerRow): ScreenerRow {
  const c = useLiveCtx(r.coin);
  if (!c) return r;
  const chg = (v: number | null) => (v == null ? null : ((c.px / r.price) * (1 + v / 100) - 1) * 100);
  return {
    ...r,
    price: c.px,
    chg15m: chg(r.chg15m), chg1h: chg(r.chg1h), chg4h: chg(r.chg4h), chg24h: chg(r.chg24h) ?? r.chg24h,
    volume24h: c.volume24h || r.volume24h,
    oiUsd: c.oiUsd || r.oiUsd,
    funding8h: c.fundingHourly * 8 * 100,
    fundingApr: c.fundingHourly * 24 * 365 * 100,
  };
}
