// Starts the landing page's data while the account settings are still on their way, from what
// this browser remembers of the last visit. A wrong guess (settings changed on another device)
// only costs a request: the page then asks for the right coin itself.
import type { QueryClient } from "@tanstack/react-query";
import { fetchRegime } from "@/lib/bias/use-regime";
import { CHART_INTERVALS, candleQueryOptions, fetchBiasCtx, fetchFlowRecent, type ChartInterval } from "@/lib/hooks/use-orderflow";
import { fetchAnalytics } from "@/lib/analytics/fetch";
import { PREFS_KEY, parsePrefs } from "@/lib/prefs/prefs";
import { ownedBy } from "@/lib/prefs/sync";
import { fetchScreener, SCREENER_KEY } from "@/lib/screener/fetch";

export function warmStart(qc: QueryClient, userId: string) {
  try {
    if (!ownedBy(userId)) return; // first visit here, or someone else's settings
    const q = new URLSearchParams(window.location.search);
    if (q.has("track") || q.has("setup")) return;
    const { trading } = parsePrefs(localStorage.getItem(PREFS_KEY));
    const linked = q.get("chart");
    let page: string = linked ? "terminal" : trading.start;
    if (page === "last") page = localStorage.getItem("mako:nav:module") ?? "screener";
    const coin = linked ?? ((page === "terminal" && trading.coin) || localStorage.getItem("mako:bias:coin") || "BTC");
    if (!/^[A-Za-z0-9]{1,20}$/.test(coin)) return;
    if (page === "screener") void qc.prefetchQuery({ queryKey: SCREENER_KEY, queryFn: fetchScreener });
    else if (page === "analytics") void qc.prefetchQuery({ queryKey: ["analytics", coin], queryFn: () => fetchAnalytics(coin) });
    else if (page === "terminal") {
      const iv = [q.get("tf"), trading.tf, localStorage.getItem("mako:chart:interval")].find((x) => x && x in CHART_INTERVALS) ?? "15m";
      void qc.prefetchQuery(candleQueryOptions(coin, iv as ChartInterval));
      void qc.prefetchQuery({ queryKey: ["bias-ctx", coin], queryFn: () => fetchBiasCtx(coin) });
      void qc.prefetchQuery({ queryKey: ["flow-recent", coin], queryFn: () => fetchFlowRecent(coin) });
      void qc.prefetchQuery({ queryKey: ["regime-v2", coin], queryFn: () => fetchRegime(coin) });
    }
  } catch { /* the page loads its own data */ }
}
