/** What /api/analytics returns for one coin. */
export interface AnalyticsResp {
  coin: string;
  hourly: { t: number; c: number; v: number }[];
  funding: { t: number; apr: number }[];
  oi: { t: number; oiUsd: number }[];
  cohort: { t: number; divergence: number; relative: number | null }[];
  byHour: { hour: number; avg: number; n: number }[];
  byWeekday: { label: string; avg: number; n: number }[];
  sessions: Record<"asia" | "eu" | "us", { t: number; v: number }[]>;
  hours: { candles1h: number; days: number; oiSpanH: number };
}

export async function fetchAnalytics(coin: string): Promise<AnalyticsResp> {
  const r = await fetch(`/api/analytics?coin=${encodeURIComponent(coin)}`);
  if (!r.ok) throw new Error("analytics");
  return r.json();
}
