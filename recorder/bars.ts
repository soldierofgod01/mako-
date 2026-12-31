// 1-minute aggressive buy/sell bars for every perp, built from the wallet recorder's trade feed.
// Same numbers as the flow recorder's bars (record.ts), which covers only its 20 coins.
// Only whole minutes are kept: a minute the socket opened, dropped or went silent in is thrown
// away, so a partial bar can never take the place of a complete one (rows dedupe on coin + t).

export interface FeedTrade { coin: string; side: string; px: string; sz: string; time: number; tid?: number }
export interface BarRow { t: string; coin: string; buy: number; sell: number; n: number; o: number; h: number; l: number; c: number }
interface Bar { buy: number; sell: number; n: number; o: number; h: number; l: number; c: number }

const MIN = 60_000;
const floorMin = (t: number) => Math.floor(t / MIN) * MIN;
/** The first full minute after subscribing at `now` (10s of slack for ~180 subscriptions). */
const firstFull = (now: number) => floorMin(now + 10_000) + MIN;

export class MinuteBars {
  private bars = new Map<number, Map<string, Bar>>();
  private seen = new Map<number, Set<string>>();
  private from = Infinity;                       // nothing before this minute counts
  private coinFrom = new Map<string, number>();  // coins subscribed later (new listings)
  private closed = 0;                            // minutes before this were already handed out

  /** Socket open, subscriptions sent. */
  opened(now: number) { this.from = Math.max(firstFull(now), this.closed); this.coinFrom.clear(); }
  /** Socket gone. `lastMsgAt` = last time it was known to work: that minute and later are incomplete. */
  dropped(lastMsgAt: number) {
    this.from = Infinity;
    const cut = floorMin(lastMsgAt);
    for (const m of [...this.bars.keys()]) if (m >= cut) { this.bars.delete(m); this.seen.delete(m); }
  }
  addCoin(coin: string, now: number) { this.coinFrom.set(coin, firstFull(now)); }

  add(tr: FeedTrade) {
    const m = floorMin(tr.time);
    if (m < this.from || m < this.closed || m < (this.coinFrom.get(tr.coin) ?? 0)) return;
    const px = +tr.px, sz = +tr.sz;
    if (!(px > 0) || !(sz > 0)) return;
    if (tr.tid !== undefined) {
      let s = this.seen.get(m);
      if (!s) this.seen.set(m, (s = new Set()));
      const id = `${tr.coin}:${tr.tid}`;
      if (s.has(id)) return;
      s.add(id);
    }
    let coins = this.bars.get(m);
    if (!coins) this.bars.set(m, (coins = new Map()));
    const b = coins.get(tr.coin) ?? { buy: 0, sell: 0, n: 0, o: px, h: px, l: px, c: px };
    if (tr.side === "B") b.buy += px * sz; else b.sell += px * sz;
    b.n++; b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.c = px;
    coins.set(tr.coin, b);
  }

  /** Hand out every minute that ended at least `lagMs` ago. */
  take(now: number, lagMs: number): BarRow[] {
    const upTo = floorMin(now - lagMs); // minutes that start before this are done
    const out: BarRow[] = [];
    for (const m of [...this.bars.keys()].sort((a, b) => a - b)) {
      if (m >= upTo) continue;
      for (const [coin, b] of this.bars.get(m)!) {
        out.push({ t: new Date(m).toISOString(), coin, buy: Math.round(b.buy), sell: Math.round(b.sell), n: b.n, o: b.o, h: b.h, l: b.l, c: b.c });
      }
      this.bars.delete(m); this.seen.delete(m);
    }
    this.closed = Math.max(this.closed, upTo);
    return out;
  }
}
