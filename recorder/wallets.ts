// ════════════════════════════════════════════════════════════════
// Mako wallet recorder — runs on GitHub Actions (its own job, so its own IP
// and its own Hyperliquid rate budget, separate from the flow recorder).
//
// Tracks ~10k Hyperliquid wallets and keeps the liquidation map current:
//   • Universe: Hyperliquid leaderboard — biggest accounts + most active,
//     market makers excluded (turnover), refreshed every 6h. Wallets that
//     show up making big trades are added ("discovered").
//   • Reads (`clearinghouseState`, weight 2 of HL's 1200/min per IP) are
//     scheduled under READS_PER_MIN:
//       1. Trade-triggered — the public trade feed carries buyer + seller
//          addresses, so a tracked wallet that trades is re-read in seconds.
//       2. Whales — the ~500 biggest positions, every ~4 min regardless.
//       3. Background sweep — everyone else, round-robin.
//     A wallet that isn't trading keeps the positions it had.
//   • Every 2 min: one row per coin into Supabase `liq_map` (overwritten,
//     no history) + a `__meta` row (universe size, read rate, sweep time).
//   • Every minute: buy/sell volume per coin into `flow_bars`, for every perp. The flow
//     recorder writes its 20 coins first; here they only fill its gaps.
//
// Usage:  TRACK_TOKEN=… npx tsx recorder/wallets.ts
//   WALLETS_DRY_RUN=1 logs instead of writing.
// ════════════════════════════════════════════════════════════════

import { selectCohorts, MAX_MONTHLY_TURNOVER, type LeaderboardRow } from "../src/lib/cohorts/cohorts";
import { bucketLiqs, heatRowsFromPoints, type LiqMapCoin, type LiqMapMeta, type LiqPoint } from "../src/lib/liqmap/liqmap";
import { supabaseRpc } from "../src/lib/track/supabase";
import { newerRunExists, shouldTakeOver } from "./continuity";
import { MinuteBars, type BarRow, type FeedTrade } from "./bars";

const HL_INFO = process.env.HL_INFO_URL ?? "https://api.hyperliquid.xyz/info";
const HL_WS = process.env.HL_WS_URL ?? "wss://api.hyperliquid.xyz/ws";
const LEADERBOARD_URL = "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard";
const TOKEN = process.env.TRACK_TOKEN ?? "";
const DRY_RUN = process.env.WALLETS_DRY_RUN === "1";
const RUN_MS = Number(process.env.RUN_MINUTES ?? 340) * 60_000;
const RUN_MODE = (process.env.RUN_MODE ?? "force") as "handoff" | "schedule" | "force";
// The successor needs a full pass (~40 min) before its map is complete, so it
// starts 45 min early and stays silent until then (the old run keeps writing).
const HANDOFF_BEFORE_END_MS = 45 * 60_000;
const GH_TOKEN = process.env.GITHUB_TOKEN ?? "";
const GH_REPO = process.env.GITHUB_REPOSITORY ?? "";
const WORKFLOW_FILE = "wallet-recorder.yml";

const UNIVERSE = Number(process.env.UNIVERSE ?? 10_000);
const BY_VOLUME = Math.round(UNIVERSE * 0.15);     // slots for active traders with smaller accounts
const MAX_DISCOVERED = 2_000;
// Market makers / bots (turnover filter) are left out of Sharps/Donors, but their
// positions can still be liquidated, so the biggest are tracked for the map only.
// Not trade-triggered (they trade non-stop) and not in the whale tier: the
// background pass keeps them fresh enough (their leverage is usually low).
const MM_SLOTS = Number(process.env.MM_SLOTS ?? 1_500);
const MIN_ACCOUNT = 10_000;
const READS_PER_MIN = Number(process.env.READS_PER_MIN ?? 500); // ×2 weight = 1000 of 1200
const MAX_INFLIGHT = 12;
const WHALES = 500;
const WHALE_EVERY_MS = 4 * 60_000;
const TRIGGER_MIN_USD = 5_000;      // a trade this big re-reads the wallet
const TRIGGER_GAP_MS = 45_000;      // …at most once per 45s per wallet
const DISCOVER_MIN_USD = 100_000;   // an unknown wallet trading this much in 60s gets tracked
const PRIORITY_SHARE = 0.35;        // trade-triggered reads may use up to 35% of the budget
const LEADERBOARD_TTL = 6 * 60 * 60_000;
const WRITE_EVERY_MS = 2 * 60_000;
// History for the heatmap: one coarse frame per coin every 5 min, biggest coins only.
const HIST_EVERY_MS = 5 * 60_000;
const HIST_MIN_USD = 1_000_000;   // coins with at least this much tracked get history
const HIST_MAX_COINS = 200;
// Order-book heatmap history: the top coins' books (a fine one near price + a
// coarse wide one), averaged every 5s; one frame a minute (kept 3 days) and
// 15-min rollups (kept 14 days) in Supabase book_heat.
// Top coins by 24h volume, re-picked hourly (BTC/ETH/SOL/HYPE always in).
const BOOK_COINS = Number(process.env.BOOK_COINS ?? 50);
const BOOK_ALWAYS = ["BTC", "ETH", "SOL", "HYPE"];
// Flow bars wait this long after the minute ends, so the flow recorder's own rows land first.
const BARS_LAG_MS = 75_000;
const START_MINUTE = Math.floor(Date.now() / 60_000) * 60_000;

if (!TOKEN && !DRY_RUN) {
  console.warn("TRACK_TOKEN not set — skipping.");
  process.exit(0);
}

const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function info<T>(body: object): Promise<T> {
  const r = await fetch(HL_INFO, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (r.status === 429) throw new RateLimited();
  if (!r.ok) throw new Error(`HL ${r.status}`);
  return r.json() as Promise<T>;
}
class RateLimited extends Error { constructor() { super("429"); } }

// ── State ────────────────────────────────────────────────────────
interface Pos { coin: string; usd: number; liq: number | null; entry: number | null; lev: number | null }
interface Wallet {
  addr: string;
  tag: "sharp" | "donor" | null;
  source: "leaderboard" | "discovered";
  mm: boolean;
  accountValue: number;
  allTimePnl: number;
  positions: Pos[];
  gross: number;      // sum |usd|
  readAt: number;     // 0 = never
}
const W = new Map<string, Wallet>();
const excluded = new Set<string>();   // market makers / HFT (never discover them)
let discovered = 0;
let sweepOrder: string[] = [];
let sweepIdx = 0;
let sweepStartedAt = Date.now();
let lastSweepMin: number | null = null;

// Mark price + OI per coin, for coverage.
const ctx = new Map<string, { mark: number; oi: number; vol: number }>();
let perpCoins: string[] = [];

// ── Universe ─────────────────────────────────────────────────────
async function loadUniverse() {
  const res = await fetch(LEADERBOARD_URL);
  if (!res.ok) throw new Error(`leaderboard ${res.status}`);
  const rows = ((await res.json()) as { leaderboardRows: LeaderboardRow[] }).leaderboardRows ?? [];
  const perf = (r: LeaderboardRow, w: string) => {
    const x = r.windowPerformances.find(([k]) => k === w)?.[1];
    return { pnl: x ? +x.pnl : 0, vlm: x ? +x.vlm : 0 };
  };
  const cand: { addr: string; av: number; mv: number; pnl: number }[] = [];
  const mms: { addr: string; av: number }[] = [];
  excluded.clear();
  for (const r of rows) {
    const addr = r.ethAddress.toLowerCase();
    const av = +r.accountValue;
    const mv = perf(r, "month").vlm;
    if (!isFinite(av)) continue;
    if (av > 0 && mv / av > MAX_MONTHLY_TURNOVER) { excluded.add(addr); if (av >= MIN_ACCOUNT) mms.push({ addr, av }); continue; }
    if (av < MIN_ACCOUNT) continue;
    cand.push({ addr, av, mv, pnl: perf(r, "allTime").pnl });
  }
  const byAccount = [...cand].sort((a, b) => b.av - a.av).slice(0, UNIVERSE - BY_VOLUME);
  const chosen = new Set(byAccount.map((c) => c.addr));
  for (const c of [...cand].sort((a, b) => b.mv - a.mv)) {
    if (chosen.size >= UNIVERSE) break;
    if (c.mv > 0) chosen.add(c.addr);
  }
  const { sharps, donors } = selectCohorts(rows);
  const tag = new Map<string, "sharp" | "donor">();
  for (const s of sharps) tag.set(s.address, "sharp");
  for (const d of donors) tag.set(d.address, "donor");
  for (const a of tag.keys()) chosen.add(a); // cohorts are always tracked
  const byAddr = new Map(cand.map((c) => [c.addr, c]));
  const mmPick = mms.sort((a, b) => b.av - a.av).slice(0, MM_SLOTS);
  const mmSet = new Set(mmPick.map((m) => m.addr));
  for (const m of mmPick) { chosen.add(m.addr); byAddr.set(m.addr, { addr: m.addr, av: m.av, mv: 0, pnl: 0 }); }

  // Keep discovered wallets; drop leaderboard wallets that fell out.
  for (const [addr, w] of W) if (w.source === "leaderboard" && !chosen.has(addr)) W.delete(addr);
  for (const addr of chosen) {
    const c = byAddr.get(addr);
    const w = W.get(addr);
    if (w) {
      w.tag = tag.get(addr) ?? null;
      w.source = "leaderboard";
      w.mm = mmSet.has(addr);
      if (c) { w.accountValue = c.av; w.allTimePnl = c.pnl; }
    } else {
      W.set(addr, { addr, tag: tag.get(addr) ?? null, source: "leaderboard", mm: mmSet.has(addr), accountValue: c?.av ?? 0, allTimePnl: c?.pnl ?? 0, positions: [], gross: 0, readAt: 0 });
    }
  }
  discovered = [...W.values()].filter((w) => w.source === "discovered").length;
  // Biggest accounts first, so the map fills in from the top on a cold start.
  sweepOrder = [...W.values()].sort((a, b) => b.accountValue - a.accountValue).map((w) => w.addr);
  sweepIdx = 0;
  sweepStartedAt = Date.now();
  log(`universe: ${W.size} wallets (${sharps.length} sharps, ${donors.length} donors, ${mmPick.length} MM/bots for the map, ${discovered} discovered) from ${rows.length} leaderboard rows; ${excluded.size} MM/HFT excluded`);
}

// ── Reading a wallet ─────────────────────────────────────────────
interface ChState {
  marginSummary?: { accountValue: string };
  assetPositions: { position: { coin: string; szi: string; positionValue: string; liquidationPx: string | null; entryPx: string | null; leverage?: { value: number } } }[];
}
let reads: number[] = [];
let readErrors = 0;
let rateLimitedUntil = 0;

async function readWallet(addr: string) {
  const w = W.get(addr);
  if (!w) return;
  try {
    const s = await info<ChState>({ type: "clearinghouseState", user: addr });
    w.positions = (s.assetPositions ?? []).map(({ position: p }) => {
      const v = Math.abs(+p.positionValue);
      const liq = p.liquidationPx ? +p.liquidationPx : 0;
      const entry = p.entryPx ? +p.entryPx : 0;
      return { coin: p.coin, usd: +p.szi < 0 ? -v : v, liq: liq > 0 ? liq : null, entry: entry > 0 ? entry : null, lev: p.leverage?.value ?? null };
    }).filter((p) => p.usd !== 0 && isFinite(p.usd));
    w.gross = w.positions.reduce((t, p) => t + Math.abs(p.usd), 0);
    const av = s.marginSummary ? +s.marginSummary.accountValue : NaN;
    if (isFinite(av)) w.accountValue = av;
    w.readAt = Date.now();
    reads.push(w.readAt);
    // A discovered wallet that turns out to be a market maker (positions in
    // lots of coins) isn't a directional view: drop it.
    if (w.source === "discovered" && w.positions.length > 20) { W.delete(addr); excluded.add(addr); discovered--; }
  } catch (e) {
    if (e instanceof RateLimited) {
      rateLimitedUntil = Date.now() + 60_000;
      log("429 from HL — slowing down for 60s");
    } else readErrors++;
  }
}

// ── Scheduler ────────────────────────────────────────────────────
const priority = new Map<string, number>(); // addr → trade USD that triggered it
const lastTriggered = new Map<string, number>();
let inflight = 0;
let tokens = 0;
let lastRefill = Date.now();

function nextWhale(now: number): string | null {
  // Recomputed lazily: the biggest current positions (falls back to account value before first read).
  if (now - whalesAt > 30_000) {
    whales = [...W.values()]
      .filter((w) => !w.mm)
      .sort((a, b) => (b.gross || b.accountValue * 0.5) - (a.gross || a.accountValue * 0.5))
      .slice(0, WHALES).map((w) => w.addr);
    whalesAt = now;
  }
  let best: string | null = null, oldest = Infinity;
  for (const a of whales) {
    const w = W.get(a);
    if (!w || inflightSet.has(a)) continue;
    if (now - w.readAt >= WHALE_EVERY_MS && w.readAt < oldest) { oldest = w.readAt; best = a; }
  }
  return best;
}
let whales: string[] = [];
let whalesAt = 0;
const inflightSet = new Set<string>();
let priorityUsed = 0, totalUsed = 0;

function nextSweep(): string | null {
  for (let n = 0; n < sweepOrder.length; n++) {
    if (sweepIdx >= sweepOrder.length) {
      lastSweepMin = (Date.now() - sweepStartedAt) / 60_000;
      log(`background pass done in ${lastSweepMin.toFixed(1)} min`);
      sweepIdx = 0;
      sweepStartedAt = Date.now();
    }
    const a = sweepOrder[sweepIdx++];
    if (W.has(a) && !inflightSet.has(a)) return a;
  }
  return null;
}

function pick(now: number): string | null {
  // Shares of the read budget: trade-triggered ≤ PRIORITY_SHARE, whales as they
  // come due (~125/min), background pass gets the rest (≥ ~40%). Before this,
  // busy traders' re-reads starved the background pass (2.5k of 10k read in 14 min).
  if (priority.size && (totalUsed < 20 || priorityUsed / totalUsed < PRIORITY_SHARE)) {
    const a = takePriority();
    if (a) return a;
  }
  return nextWhale(now) ?? nextSweep() ?? takePriority();
}

function takePriority(): string | null {
  let best: string | null = null, usd = -1;
  for (const [a, u] of priority) if (u > usd && !inflightSet.has(a)) { best = a; usd = u; }
  if (best) { priority.delete(best); priorityUsed++; }
  return best;
}

function schedulerTick() {
  const now = Date.now();
  for (const [a, usd] of followUp) {
    if (now - (lastTriggered.get(a) ?? 0) >= TRIGGER_GAP_MS) {
      followUp.delete(a);
      lastTriggered.set(a, now);
      priority.set(a, (priority.get(a) ?? 0) + usd);
    }
  }
  if (lastTriggered.size > 20_000) for (const [a, t] of lastTriggered) if (now - t > TRIGGER_GAP_MS) lastTriggered.delete(a);
  const rate = now < rateLimitedUntil ? READS_PER_MIN * 0.4 : READS_PER_MIN;
  tokens = Math.min(tokens + ((now - lastRefill) / 60_000) * rate, 8);
  lastRefill = now;
  while (tokens >= 1 && inflight < MAX_INFLIGHT) {
    const a = pick(now);
    if (!a) break;
    tokens -= 1;
    totalUsed++;
    if (totalUsed > 5_000) { totalUsed /= 2; priorityUsed /= 2; }
    inflight++;
    inflightSet.add(a);
    void readWallet(a).finally(() => { inflight--; inflightSet.delete(a); });
  }
}

// ── Trade feed (every perp) ──────────────────────────────────────
const followUp = new Map<string, number>();
const unknownFlow = new Map<string, { usd: number; t0: number }>();
let tradesSeen = 0, triggers = 0;

const flow = new MinuteBars();
function onTrades(data: (FeedTrade & { users?: [string, string] })[]) {
  const now = Date.now();
  for (const t of data) {
    tradesSeen++;
    flow.add(t);
    if (!t.users) continue;
    const usd = +t.px * +t.sz;
    if (!(usd > 0)) continue;
    for (const raw of t.users) {
      const a = raw.toLowerCase();
      const w = W.get(a);
      if (w) {
        if (usd < TRIGGER_MIN_USD || w.mm) continue;
        // Read again at most every TRIGGER_GAP_MS; trades inside the gap get
        // one follow-up read once it passes (so the last fill is never missed).
        if (now - (lastTriggered.get(a) ?? 0) < TRIGGER_GAP_MS) { followUp.set(a, (followUp.get(a) ?? 0) + usd); continue; }
        lastTriggered.set(a, now);
        priority.set(a, (priority.get(a) ?? 0) + usd);
        triggers++;
      } else if (!excluded.has(a) && discovered < MAX_DISCOVERED) {
        const f = unknownFlow.get(a);
        if (!f || now - f.t0 > 60_000) unknownFlow.set(a, { usd, t0: now });
        else f.usd += usd;
        if ((unknownFlow.get(a)?.usd ?? 0) >= DISCOVER_MIN_USD) {
          unknownFlow.delete(a);
          W.set(a, { addr: a, tag: null, source: "discovered", mm: false, accountValue: 0, allTimePnl: 0, positions: [], gross: 0, readAt: 0 });
          sweepOrder.push(a);
          discovered++;
          priority.set(a, usd);
        }
      }
    }
  }
  if (unknownFlow.size > 50_000) {
    for (const [a, f] of unknownFlow) if (now - f.t0 > 60_000) unknownFlow.delete(a);
  }
}

let ws: WebSocket | null = null;
let wsOpen = false;
let lastMsgAt = Date.now();
let attempts = 0;
// Reconnects with backoff. A socket that hangs (no open, no close — seen during an HL
// outage on 5 Dec, which froze the trade feed for 35 min) is caught by the watchdog below.
function connect() {
  try { ws?.close(); } catch { /* ignore */ }
  lastMsgAt = Date.now();
  let sock: WebSocket;
  try { sock = new WebSocket(HL_WS); } catch (e) { log("ws create failed", String(e).slice(0, 80)); scheduleReconnect(); return; }
  ws = sock;
  sock.onopen = () => {
    if (ws !== sock) return;
    wsOpen = true;
    attempts = 0;
    lastMsgAt = Date.now();
    log(`ws open — subscribing trades for ${perpCoins.length} coins + ${BH.size} books`);
    for (const c of perpCoins) sock.send(JSON.stringify({ method: "subscribe", subscription: { type: "trades", coin: c } }));
    subscribeBooks();
    flow.opened(Date.now());
  };
  sock.onmessage = (ev) => {
    if (ws !== sock) return;
    lastMsgAt = Date.now();
    try {
      const msg = JSON.parse(String(ev.data));
      if (msg.channel === "trades") onTrades(msg.data);
      else if (msg.channel === "l2Book") onBook(msg.data);
    } catch { /* ignore */ }
  };
  sock.onclose = () => {
    if (ws !== sock) return; // an old socket we replaced
    wsOpen = false;
    flow.dropped(lastMsgAt);
    scheduleReconnect();
  };
  sock.onerror = () => { /* onclose handles it */ };
}
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleReconnect() {
  if (reconnectTimer) return;
  const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempts++, 5));
  log(`ws down, reconnecting in ${delay}ms`);
  reconnectTimer = setTimeout(() => { reconnectTimer = null; connect(); }, delay);
}
/** No message for 45s (trades on ~180 coins never go that quiet) = dead socket: replace it. */
function wsWatchdog() {
  if (reconnectTimer) return;
  if (Date.now() - lastMsgAt > 45_000) {
    log("ws silent for 45s — forcing reconnect");
    wsOpen = false;
    flow.dropped(lastMsgAt);
    try { ws?.close(); } catch { /* ignore */ }
    ws = null;
    scheduleReconnect();
  }
}

async function pollCtx() {
  try {
    const [meta, ctxs] = await info<[{ universe: { name: string; isDelisted?: boolean }[] }, { markPx: string; openInterest: string; dayNtlVlm: string }[]]>({ type: "metaAndAssetCtxs" });
    const coins: string[] = [];
    meta.universe.forEach((a, i) => {
      const c = ctxs[i];
      if (!c || a.isDelisted) return;
      ctx.set(a.name, { mark: +c.markPx, oi: +c.openInterest, vol: +c.dayNtlVlm || 0 });
      coins.push(a.name);
    });
    // New listings: subscribe without reconnecting.
    const fresh = coins.filter((c) => !perpCoins.includes(c));
    perpCoins = coins;
    if (wsOpen && fresh.length) for (const c of fresh) {
      ws?.send(JSON.stringify({ method: "subscribe", subscription: { type: "trades", coin: c } }));
      flow.addCoin(c, Date.now());
    }
  } catch (e) { log("ctx poll failed", String(e).slice(0, 100)); }
}

// ── Order-book heatmap recording ─────────────────────────────────
type Lv = [number, number];
interface BookHeat {
  sig: number | null;
  fine: { tick: number; lv: Lv[]; t: number } | null;
  coarse: { tick: number; lv: Lv[]; t: number } | null;
  acc: { min: number; n: number; fine: Map<number, number>; coarse: Map<number, number>; fineTick: number; coarseTick: number } | null;
  q: { slot: number; n: number; fine: Map<number, number>; coarse: Map<number, number>; fineTick: number; coarseTick: number } | null;
}
const BH = new Map<string, BookHeat>();
const pendingHeat: object[] = [];

// Same aggregation as the Terminal's book (≈0.2% of price per 20 levels, 3–5 sig figs).
function pickSigFigs(price: number): number {
  const mag = Math.floor(Math.log10(price));
  for (const n of [5, 4, 3]) if ((20 * Math.pow(10, mag - n + 1)) / price >= 0.002) return n;
  return 3;
}
const heatSig = (fine: number) => Math.max(2, fine - 1);

function bookSub(coin: string, b: BookHeat, method: "subscribe" | "unsubscribe") {
  if (b.sig === null) return;
  ws?.send(JSON.stringify({ method, subscription: { type: "l2Book", coin, nSigFigs: b.sig } }));
  ws?.send(JSON.stringify({ method, subscription: { type: "l2Book", coin, nSigFigs: heatSig(b.sig) } }));
}
function subscribeBooks() {
  for (const [coin, b] of BH) {
    const mark = ctx.get(coin)?.mark;
    if (!mark) continue;
    b.sig ??= pickSigFigs(mark);
    bookSub(coin, b, "subscribe");
  }
}
/** Re-pick the recorded coins: the top BOOK_COINS by 24h volume. */
function pickBookCoins() {
  const want = new Set(BOOK_ALWAYS.filter((c) => ctx.has(c)));
  for (const [c] of [...ctx].sort((a, b) => b[1].vol - a[1].vol)) { if (want.size >= BOOK_COINS) break; want.add(c); }
  let added = 0, removed = 0;
  for (const [coin, b] of BH) if (!want.has(coin)) { if (wsOpen) bookSub(coin, b, "unsubscribe"); BH.delete(coin); removed++; }
  for (const coin of want) {
    if (BH.has(coin)) continue;
    const b: BookHeat = { sig: null, fine: null, coarse: null, acc: null, q: null };
    const mark = ctx.get(coin)?.mark;
    if (mark) b.sig = pickSigFigs(mark);
    BH.set(coin, b);
    if (wsOpen) bookSub(coin, b, "subscribe");
    added++;
  }
  if (added || removed) log(`book heatmap coins: ${BH.size} (+${added} −${removed})`);
}

function onBook(d: { coin: string; levels: { px: string; sz: string }[][] }) {
  const b = BH.get(d.coin);
  if (!b || b.sig === null || !Array.isArray(d.levels) || d.levels.length < 2) return;
  const bids = d.levels[0], asks = d.levels[1];
  if (!bids.length || !asks.length) return;
  const mid = (+bids[0].px + +asks[0].px) / 2;
  if (!(mid > 0)) return;
  const fineTick = Math.pow(10, Math.floor(Math.log10(mid)) - b.sig + 1);
  let spacing = Infinity;
  for (let i = 1; i < bids.length; i++) { const g = Math.abs(+bids[i - 1].px - +bids[i].px); if (g > 0) spacing = Math.min(spacing, g); }
  const lv: Lv[] = [];
  for (const l of [...bids, ...asks]) { const px = +l.px, usd = px * +l.sz; if (px > 0 && usd > 0) lv.push([px, usd]); }
  // Two books share the channel: the coarse one has ~10× the level spacing.
  if (spacing > fineTick * 3) b.coarse = { tick: fineTick * 10, lv, t: Date.now() };
  else b.fine = { tick: fineTick, lv, t: Date.now() };
}

const avgOf = (m: Map<number, number>, n: number): Lv[] => [...m].map(([px, u]) => [px, Math.round(u / n)] as Lv).filter(([, u]) => u > 0);

function closeMinute(coin: string, b: BookHeat, a: NonNullable<BookHeat["acc"]>) {
  if (a.min <= START_MINUTE || a.n < 3) return; // partial first minute / too few samples
  pendingHeat.push({ coin, res: "1m", t: new Date(a.min).toISOString(), data: { fineTick: a.fineTick, coarseTick: a.coarseTick, fine: avgOf(a.fine, a.n), coarse: avgOf(a.coarse, a.n) } });
  const slot = Math.floor(a.min / 900_000) * 900_000;
  if (b.q && b.q.slot !== slot) {
    const q = b.q;
    if (q.n >= 10) pendingHeat.push({ coin, res: "15m", t: new Date(q.slot).toISOString(), data: { fineTick: q.fineTick, coarseTick: q.coarseTick, fine: avgOf(q.fine, q.n), coarse: avgOf(q.coarse, q.n) } });
    b.q = null;
  }
  b.q ??= { slot, n: 0, fine: new Map(), coarse: new Map(), fineTick: a.fineTick, coarseTick: a.coarseTick };
  const q = b.q;
  q.n++;
  // 15-min rows snap to their tick so a drifting price doesn't scatter them.
  const into = (src: Map<number, number>, dst: Map<number, number>, tick: number) => {
    for (const [px, u] of src) { const k = tick > 0 ? Number((Math.round(px / tick) * tick).toPrecision(8)) : px; dst.set(k, (dst.get(k) ?? 0) + u / a.n); }
  };
  into(a.fine, q.fine, a.fineTick);
  into(a.coarse, q.coarse, a.coarseTick);
  q.fineTick = a.fineTick; q.coarseTick = a.coarseTick;
}

/** Every 5s: add each heat coin's latest books (if fresh) to this minute's average. */
function sampleBooks() {
  const now = Date.now();
  const min = Math.floor(now / 60_000) * 60_000;
  for (const [coin, b] of BH) {
    if (!b.acc || b.acc.min !== min) {
      if (b.acc) closeMinute(coin, b, b.acc);
      b.acc = { min, n: 0, fine: new Map(), coarse: new Map(), fineTick: b.fine?.tick ?? 0, coarseTick: b.coarse?.tick ?? 0 };
    }
    const a = b.acc;
    const fresh = (x: BookHeat["fine"]) => (x && now - x.t < 15_000 ? x : null);
    const f = fresh(b.fine), c = fresh(b.coarse);
    if (!f && !c) continue;
    a.n++;
    for (const [px, u] of f?.lv ?? []) a.fine.set(px, (a.fine.get(px) ?? 0) + u);
    for (const [px, u] of c?.lv ?? []) a.coarse.set(px, (a.coarse.get(px) ?? 0) + u);
    if (f) a.fineTick = f.tick;
    if (c) a.coarseTick = c.tick;
  }
}

// A backlog goes out in small saves, oldest first, and stops at the first failure. Sending it
// whole made each retry bigger than the last (155 KB → 25 MB) until the database fell over.
const HEAT_CHUNK = 100;            // rows per save (2 min of 50 coins)
const HEAT_CHUNKS_PER_FLUSH = 5;
const HEAT_BACKLOG = 3_000;        // ~1 h; older frames are dropped
let flushingHeat = false;
async function flushHeat() {
  if (!pendingHeat.length || flushingHeat) return;
  if (DRY_RUN) { log("DRY heat", pendingHeat.splice(0).length); return; }
  flushingHeat = true;
  try {
    for (let i = 0; i < HEAT_CHUNKS_PER_FLUSH && pendingHeat.length; i++) {
      const batch = pendingHeat.splice(0, HEAT_CHUNK);
      try { await supabaseRpc("book_heat_ingest", { p_token: TOKEN, p_rows: batch }); }
      catch (e) { log("heat write failed (will retry)", String(e).slice(0, 120)); pendingHeat.unshift(...batch); break; }
    }
    if (pendingHeat.length > HEAT_BACKLOG) pendingHeat.splice(0, pendingHeat.length - HEAT_BACKLOG);
  } finally { flushingHeat = false; }
}

// ── Flow bars (every perp) ───────────────────────────────────────
// Same rule as the heatmap: small saves, oldest first, stop at the first failure.
const BARS_CHUNK = 400;             // a normal minute is under 180 rows
const BARS_CHUNKS_PER_FLUSH = 5;
const BARS_BACKLOG = 15_000;        // over 1 h; older rows are dropped
let pendingBars: BarRow[] = [];
let barsWritten = 0;
let flushingBars = false;
async function flushBars() {
  pendingBars.push(...flow.take(Date.now(), BARS_LAG_MS));
  if (!pendingBars.length || flushingBars) return;
  if (DRY_RUN) { for (const b of pendingBars.splice(0)) console.log("DRYBAR", JSON.stringify(b)); return; }
  flushingBars = true;
  try {
    for (let i = 0; i < BARS_CHUNKS_PER_FLUSH && pendingBars.length; i++) {
      const batch = pendingBars.slice(0, BARS_CHUNK);
      try { barsWritten += (await supabaseRpc<{ bars: number }>("flow_bars_ingest", { p_token: TOKEN, p_bars: batch })).bars; }
      catch (e) { log("bars write failed (will retry)", String(e).slice(0, 120)); break; }
      pendingBars = pendingBars.slice(batch.length);
    }
    if (pendingBars.length > BARS_BACKLOG) pendingBars = pendingBars.slice(-BARS_BACKLOG);
  } finally { flushingBars = false; }
}

// ── Build + write the map ────────────────────────────────────────
// Liquidation points per coin from the last build, for the heatmap history rows.
let lastPoints = new Map<string, LiqPoint[]>();
function buildMaps(): LiqMapCoin[] {
  const now = Date.now();
  const pts = new Map<string, LiqPoint[]>();
  const agg = new Map<string, { l: number; s: number; w: number; mm: number }>();
  for (const w of W.values()) {
    for (const p of w.positions) {
      const a = agg.get(p.coin) ?? { l: 0, s: 0, w: 0, mm: 0 };
      if (p.usd > 0) a.l += p.usd; else a.s -= p.usd;
      if (w.mm) a.mm += Math.abs(p.usd);
      a.w++;
      agg.set(p.coin, a);
      if (p.liq) {
        const arr = pts.get(p.coin) ?? [];
        arr.push({ px: p.liq, usd: Math.abs(p.usd), long: p.usd > 0, sharp: w.tag === "sharp" });
        pts.set(p.coin, arr);
      }
    }
  }
  lastPoints = pts;
  const out: LiqMapCoin[] = [];
  for (const [coin, a] of agg) {
    const c = ctx.get(coin);
    if (!c || !(c.mark > 0)) continue;
    const oiUsd = c.oi * c.mark;
    out.push({
      coin, t: now, px: c.mark, wallets: a.w,
      longUsd: Math.round(a.l), shortUsd: Math.round(a.s), mmUsd: Math.round(a.mm),
      coverage: oiUsd > 0 ? Math.min(1, Math.round(((a.l + a.s) / (2 * oiUsd)) * 1000) / 1000) : null,
      levels: bucketLiqs(pts.get(coin) ?? [], c.mark),
    });
  }
  return out;
}

// ── Cost basis: entry prices of every tracked position (Analytics → Cost basis, Key levels) ──
// One extra liq_map row per coin, keyed "e:<COIN>", so /api/liqmap never carries this weight.
// Market-maker / bot wallets are left out: their entries are inventory, not trades.
const ENTRY_CAP = 2500; // biggest positions per coin
const ENTRY_MIN = 5;    // skip coins with fewer tracked positions
const sig = (x: number) => +x.toPrecision(6);
function buildEntryRows(t: string) {
  const by = new Map<string, [number, number][]>();
  for (const w of W.values()) {
    if (w.mm || w.readAt === 0) continue;
    for (const p of w.positions) {
      if (!p.entry || !p.usd) continue;
      const arr = by.get(p.coin) ?? [];
      arr.push([sig(p.entry), Math.round(p.usd)]);
      by.set(p.coin, arr);
    }
  }
  const rows: { coin: string; t: string; data: unknown }[] = [];
  for (const [coin, arr] of by) {
    if (arr.length < ENTRY_MIN) continue;
    arr.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    rows.push({ coin: `e:${coin}`, t, data: { t: Date.parse(t), positions: arr.length, entries: arr.slice(0, ENTRY_CAP) } });
  }
  return rows;
}

function meta(): LiqMapMeta {
  const now = Date.now();
  reads = reads.filter((t) => now - t < 5 * 60_000);
  return {
    t: now,
    universe: W.size,
    discovered,
    reads1m: reads.filter((t) => now - t < 60_000).length,
    fresh5m: [...W.values()].filter((w) => now - w.readAt < 5 * 60_000).length,
    sweepMin: lastSweepMin !== null ? Math.round(lastSweepMin * 10) / 10 : null,
  };
}

let writes = 0;
let lastHistSlot = 0;
async function write() {
  const read = [...W.values()].filter((w) => w.readAt > 0).length;
  // Don't publish a half-empty map on a cold start: wait until the biggest
  // wallets (the first ~1,500 in the pass) are in.
  if (read < Math.min(1_500, W.size * 0.15)) { log(`warming up: ${read}/${W.size} wallets read`); return; }
  if (RUN_MODE === "handoff" && lastSweepMin === null) return; // previous run is still writing a complete map
  const maps = buildMaps();
  const m = meta();
  const rows = [
    ...maps.map((x) => ({ coin: x.coin, t: new Date(x.t).toISOString(), data: x })),
    { coin: "__meta", t: new Date(m.t).toISOString(), data: { ...m, read } },
  ];
  // Heatmap history: first write in each 5-min slot, once a full pass has run
  // (a half-read map would show as a fake jump in the heatmap).
  const slot = Math.floor(Date.now() / HIST_EVERY_MS) * HIST_EVERY_MS;
  let hist: object[] | null = null;
  if (slot !== lastHistSlot && lastSweepMin !== null) {
    hist = [...maps]
      .filter((x) => x.longUsd + x.shortUsd >= HIST_MIN_USD && x.levels.length > 0)
      .sort((a, b) => b.longUsd + b.shortUsd - (a.longUsd + a.shortUsd))
      .slice(0, HIST_MAX_COINS)
      .map((x) => ({ coin: x.coin, t: new Date(slot).toISOString(), data: { px: x.px, ...heatRowsFromPoints(lastPoints.get(x.coin) ?? [], x.px) } }));
  }
  try {
    if (DRY_RUN) {
      const btc = maps.find((x) => x.coin === "BTC");
      log("DRY", `coins=${maps.length}`, JSON.stringify(m), btc ? `BTC cov=${btc.coverage} wallets=${btc.wallets} levels=${btc.levels.length}` : "");
    } else {
      await supabaseRpc("liq_ingest", { p_token: TOKEN, p_rows: rows, p_hist: hist });
      if (hist) lastHistSlot = slot;
      // Separate call, so a failure here never blocks the liquidation map itself.
      if (lastSweepMin !== null) {
        try { await supabaseRpc("liq_ingest", { p_token: TOKEN, p_rows: buildEntryRows(new Date(m.t).toISOString()), p_hist: null }); }
        catch (e) { log("entries write failed", String(e).slice(0, 160)); }
      }
    }
    writes++;
  } catch (e) { log("write failed", String(e).slice(0, 160)); }
}

// ── Continuity (same pattern as the flow recorder) ───────────────
/** Seconds since the last write, null if there is none, undefined if the database didn't answer. */
async function heartbeatAge(): Promise<number | null | undefined> {
  try { return (await supabaseRpc<{ age_s: number | null }>("liq_heartbeat", {})).age_s; }
  catch { return undefined; }
}
async function dispatchNext() {
  if (!GH_TOKEN || !GH_REPO) return;
  const runId = Number(process.env.GITHUB_RUN_ID ?? 0);
  if (runId && await newerRunExists({ repo: GH_REPO, token: GH_TOKEN, workflow: WORKFLOW_FILE, runId, branch: process.env.GITHUB_REF_NAME ?? "main" })) {
    log("a newer recorder is already running — no handoff");
    return;
  }
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(`https://api.github.com/repos/${GH_REPO}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
        method: "POST",
        headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
        body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME ?? "main", inputs: { mode: "handoff" } }),
      });
      if (r.status === 204) { log("handoff: next run dispatched"); return; }
      log(`handoff HTTP ${r.status}`);
    } catch (e) { log("handoff failed", String(e).slice(0, 100)); }
    await sleep(15_000 * (i + 1));
  }
}

// ── Main ─────────────────────────────────────────────────────────
async function main() {
  const start = Date.now();
  if (RUN_MODE === "schedule") {
    if (!(await shouldTakeOver(heartbeatAge, 600, log))) process.exit(0);
  }
  await pollCtx();
  pickBookCoins();
  await loadUniverse();
  connect();
  const timers = [
    setInterval(schedulerTick, 100),
    setInterval(sampleBooks, 5_000),
    setInterval(wsWatchdog, 15_000),
    setInterval(() => { if (wsOpen) try { ws?.send(JSON.stringify({ method: "ping" })); } catch { /* ignore */ } }, 30_000),
    setInterval(pickBookCoins, 60 * 60_000),
    setInterval(() => { void flushHeat(); }, 60_000),
    setInterval(() => { void flushBars(); }, 15_000),
    setInterval(pollCtx, 60_000),
    setInterval(() => { void loadUniverse().catch((e) => log("universe refresh failed", String(e).slice(0, 100))); }, LEADERBOARD_TTL),
    setInterval(() => { void write(); }, WRITE_EVERY_MS),
    setInterval(() => {
      const m = meta();
      log(`wallets=${m.universe} disc=${m.discovered} reads/min=${m.reads1m} fresh5m=${m.fresh5m} sweep=${m.sweepMin ?? "-"}m queue=${priority.size} trades=${tradesSeen} triggers=${triggers} errors=${readErrors} writes=${writes} bars=${barsWritten}`);
    }, 60_000),
  ];
  let handedOff = false;
  const end = setInterval(() => {
    if (!handedOff && RUN_MS >= 60 * 60_000 && Date.now() - start > RUN_MS - HANDOFF_BEFORE_END_MS) { handedOff = true; void dispatchNext(); }
    if (Date.now() - start > RUN_MS) {
      clearInterval(end);
      timers.forEach(clearInterval);
      try { ws?.close(); } catch { /* ignore */ }
      log("run time reached — exit");
      process.exit(0);
    }
  }, 5_000);
}

main().catch((e) => { console.error(e); process.exit(1); });
