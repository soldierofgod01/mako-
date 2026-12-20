export interface ScreenerRow {
  coin: string; symbol: string; price: number; maxLeverage: number;
  chg15m: number | null; chg1h: number | null; chg4h: number | null; chg24h: number;
  volume24h: number; relVol: number | null; oiUsd: number;
  oiChg1h: number | null; oiChg4h: number | null; oiChg24h: number | null;
  funding8h: number; fundingApr: number;
  sharpsNet: number | null; sharpsN: number; donorsNet: number | null; donorsN: number;
  divergence: number | null; relative: number | null; positioning: number;
  liqDistPct: number | null; liqUsd: number | null; liqSide: "long" | "short" | null;
  spark: number[]; vol1h: number | null; oiVolRatio: number | null;
}

// Shared Screener formatting — used by the table and the Positioning map.

export type FundUnit = "1h" | "8h" | "apr";

// Screener-only change colours: brighter than the app's emerald so moves
// pop at a glance, but kept off the brand mint (#33FFA3) so the two greens
// don't blur together.
export const UP = "text-[#0ECB81]";
export const DN = "text-[#F6465D]";
export const UP_HEX = "#0ECB81";
export const DN_HEX = "#F6465D";

// ─── Formatting ───
export const usd = (x: number) => {
  const a = Math.abs(x);
  if (a >= 1e9) return `$${(x / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(x / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `$${(x / 1e3).toFixed(0)}K`;
  return `$${x.toFixed(0)}`;
};
export const price = (p: number) => {
  if (p >= 1000) return p.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (p >= 1) return p.toFixed(p >= 100 ? 2 : 3);
  if (p >= 0.01) return p.toFixed(4);
  return p.toPrecision(4);
};
export const Dash = () => <span className="text-txt-dim">—</span>;

export function Pct({ v, digits = 2 }: { v: number | null; digits?: number }) {
  if (v == null || !isFinite(v)) return <Dash />;
  return <span className={v > 0 ? UP : v < 0 ? DN : "text-txt-secondary"}>{v > 0 ? "+" : ""}{v.toFixed(digits)}%</span>;
}
export function Lean({ net, n }: { net: number | null; n: number }) {
  if (net == null || n === 0) return <Dash />;
  const p = Math.round(net * 100);
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className={p > 10 ? UP : p < -10 ? DN : "text-txt-secondary"}>{p > 10 ? `${p}% L` : p < -10 ? `${-p}% S` : "flat"}</span>
      <span className="text-txt-muted text-[12px]">{n}</span>
    </span>
  );
}
export const signed = (v: number | null) =>
  v == null ? <Dash /> : <span className={v >= 25 ? UP : v <= -25 ? DN : "text-txt-secondary"}>{v > 0 ? "+" : ""}{v}</span>;

export function fundingText(r: ScreenerRow, u: FundUnit) {
  const v = u === "1h" ? r.funding8h / 8 : u === "8h" ? r.funding8h : r.fundingApr;
  const d = u === "apr" ? 1 : u === "1h" ? 5 : 4;
  return `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;
}

