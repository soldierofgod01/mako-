"use client";
// A coin at a glance: 24h chart, positioning and nearby liquidations. The preview in
// the search window. (Tried as a hover card in the Screener; it repeated the row.)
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
