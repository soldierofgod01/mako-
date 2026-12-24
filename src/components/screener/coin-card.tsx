"use client";
// A coin at a glance: 24h chart, positioning and nearby liquidations. Shown when
// you rest on a coin in the Screener, and as the preview in the search window.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TokenIcon } from "@/components/scanner/token-icon";
import { Roll } from "@/components/ui/roll";
import type { ScreenerRow } from "@/lib/screener/build";
import { useLiveRow } from "@/lib/screener/live";
import { Dash, fundingText, Lean, Pct, price, usd } from "./format";
import { Spark } from "./spark";

const Line = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3">
    <span className="text-[12px] text-txt-muted">{label}</span>
    <span className="ds-num text-[13px] text-txt-primary">{children}</span>
  </div>
);

export function CoinGlance({ row }: { row: ScreenerRow }) {
  const r = useLiveRow(row);
  const enough = r.spark.length >= 3;
  return (
    <div className="p-4">
      <div className="flex items-center gap-2.5">
        <TokenIcon symbol={r.coin} size={26} />
        <span className="text-[15px] font-semibold text-txt-primary">{r.coin}</span>
        <span className="ml-auto text-right leading-[1.25]">
          <span className="block ds-num text-[15px] font-semibold text-txt-primary"><Roll text={price(r.price)} id={r.coin} /></span>
          <span className="block ds-num text-[12px]"><Pct v={r.chg24h} /></span>
        </span>
      </div>
      <div className="mt-3">
        <Spark pts={r.spark} w={272} h={72} fluid />
        {enough && (
          <div className="mt-1 flex justify-between ds-num text-[11px] text-txt-muted">
            <span>24h low {price(Math.min(...r.spark))}</span>
            <span>high {price(Math.max(...r.spark))}</span>
          </div>
        )}
      </div>
      <div className="mt-3 pt-3 border-t border-border flex flex-col gap-1.5">
        <Line label="Sharps (best wallets)"><Lean net={r.sharpsNet} n={r.sharpsN} /></Line>
        <Line label="Donors (worst wallets)"><Lean net={r.donorsNet} n={r.donorsN} /></Line>
        <Line label="Funding 8h">{fundingText(r, "8h")}</Line>
        <Line label="Open interest, 24h">{usd(r.oiUsd)} <span className="text-[12px]"><Pct v={r.oiChg24h} digits={1} /></span></Line>
        <Line label="Volume 24h">{usd(r.volume24h)}</Line>
        <Line label="Nearest liquidations">
          {r.liqDistPct == null ? <Dash /> : <>{r.liqDistPct > 0 ? "+" : ""}{r.liqDistPct.toFixed(1)}% <span className="text-[12px] text-txt-muted">{usd(r.liqUsd ?? 0)} {r.liqSide === "long" ? "longs" : "shorts"}</span></>}
        </Line>
      </div>
    </div>
  );
}

const REST_MS = 450;
const LEAVE_MS = 120;
const W = 304;

/** One card for the whole table: rest on a coin to open it, then it follows you down the list. */
export function useCoinHover() {
  const [at, setAt] = useState<{ row: ScreenerRow; x: number; y: number } | null>(null);
  const openRef = useRef(false);
  const timer = useRef(0);
  useEffect(() => { openRef.current = !!at; }, [at]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const hide = () => { window.clearTimeout(timer.current); setAt(null); };
  const enter = (row: ScreenerRow, el: HTMLElement) => {
    window.clearTimeout(timer.current);
    const show = () => {
      if (!el.isConnected) return;
      const b = el.getBoundingClientRect();
      setAt({ row, x: b.right + 4, y: b.top + b.height / 2 });
    };
    if (openRef.current) show();
    else timer.current = window.setTimeout(show, REST_MS);
  };
  const leave = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setAt(null), openRef.current ? LEAVE_MS : 0); };
  return { card: at && <HoverCard {...at} />, enter, leave, hide };
}

function HoverCard({ row, x, y }: { row: ScreenerRow; x: number; y: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(330);
  useEffect(() => { if (ref.current) setH(ref.current.offsetHeight); }, [row.coin]);
  const top = Math.max(8, Math.min(window.innerHeight - h - 8, y - 60));
  return createPortal(
    <div
      ref={ref} data-coin-card={row.coin}
      className="mako-hovercard fixed left-0 top-0 z-[70] rounded-xl border border-white/[0.12] bg-popover shadow-2xl pointer-events-none"
      style={{ width: W, transform: `translate(${Math.min(x, window.innerWidth - W - 8)}px, ${top}px)` }}
    >
      <CoinGlance key={row.coin} row={row} />
    </div>,
    document.body,
  );
}
