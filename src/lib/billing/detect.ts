// ════════════════════════════════════════════════════════════════
// Finds a USDC payment from the user's address to Mako's address.
//   Hyperliquid  ledger of Mako's account (userNonFundingLedgerUpdates):
//                "send" / "spotTransfer" (token USDC, amount) and the older
//                "internalTransfer" (usdc). Matched on sender address.
//   Arbitrum     ERC-20 Transfer logs of native USDC and bridged USDC.e,
//                filtered on from = payer and to = Mako, scanned forward
//                from a stored block so each check is a few cheap calls.
// Both return every transfer of at least the asked amount, oldest first; the
// caller tries them in order and the database (billing_pay) skips tx ids it
// has already credited and rejects wrong payers and short pays.
// ════════════════════════════════════════════════════════════════
import { PAY_ADDRESS, type BillingIntent } from "./plans";

const HL_INFO = "https://api.hyperliquid.xyz/info";
const ARB_RPC = process.env.ARB_RPC_URL ?? "https://arb1.arbitrum.io/rpc";
// Native USDC and bridged USDC.e on Arbitrum One (6 decimals each).
const ARB_USDC = ["0xaf88d065e77c8cc2239327c5edb3a432268e5831", "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8"];
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
// Payments made shortly before the intent was created still count.
const LOOKBACK_MS = 6 * 60 * 60_000;
const ARB_BLOCKS_PER_HOUR = 14_400; // ~0.25s blocks
const ARB_CHUNK = 100_000;
const ARB_MAX_CHUNKS = 4;

export type Found = { tx: string; payer: string; amount: number };

type LedgerRow = { time: number; hash: string; delta: Record<string, unknown> };

export async function findHlPayments(intent: BillingIntent): Promise<Found[]> {
  const startTime = Date.parse(intent.created_at) - LOOKBACK_MS;
  const res = await fetch(HL_INFO, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "userNonFundingLedgerUpdates", user: PAY_ADDRESS, startTime }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`hl ledger ${res.status}`);
  const rows = (await res.json()) as LedgerRow[];
  const out: Found[] = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const d = r.delta ?? {};
    const type = d.type;
    const from = String(d.user ?? "").toLowerCase();
    const to = String(d.destination ?? "").toLowerCase();
    if (from !== intent.payer || to !== PAY_ADDRESS) continue;
    let amount = NaN;
    if (type === "send" || type === "spotTransfer") {
      if (String(d.token ?? "").split(":")[0] !== "USDC") continue;
      amount = Number(d.amount);
    } else if (type === "internalTransfer") {
      amount = Number(d.usdc);
    } else continue;
    if (!(amount >= intent.amount - 0.01)) continue;
    out.push({ tx: `hl:${r.hash}`, payer: from, amount });
  }
  return out;
}

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(ARB_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`arb ${method} ${res.status}`);
  const j = (await res.json()) as { result?: T; error?: { message?: string } };
  if (j.error) throw new Error(`arb ${method}: ${j.error.message ?? "error"}`);
  return j.result as T;
}

export async function arbHead(): Promise<number> {
  return parseInt(await rpc<string>("eth_blockNumber", []), 16);
}

/** Where a new Arbitrum intent starts scanning (covers the lookback window). */
export async function arbStartBlock(): Promise<number> {
  return Math.max(0, (await arbHead()) - Math.round((LOOKBACK_MS / 3_600_000) * ARB_BLOCKS_PER_HOUR));
}

const pad = (addr: string) => "0x" + addr.replace(/^0x/, "").toLowerCase().padStart(64, "0");

type Log = { transactionHash: string; logIndex: string; data: string; blockNumber: string };

/** Scans forward from the intent's cursor. Returns the finds and the last block scanned. */
export async function findArbPayments(intent: BillingIntent): Promise<{ found: Found[]; scanned: number }> {
  const head = await arbHead();
  let from = (intent.arb_scanned_block ?? head - ARB_BLOCKS_PER_HOUR) + 1;
  let scanned = from - 1;
  const found: Found[] = [];
  for (let i = 0; i < ARB_MAX_CHUNKS && from <= head; i++) {
    const to = Math.min(head, from + ARB_CHUNK - 1);
    const logs = await rpc<Log[]>("eth_getLogs", [{
      address: ARB_USDC,
      fromBlock: "0x" + from.toString(16),
      toBlock: "0x" + to.toString(16),
      topics: [TRANSFER_TOPIC, pad(intent.payer ?? ""), pad(PAY_ADDRESS)],
    }]);
    for (const l of logs) {
      const amount = Number(BigInt(l.data)) / 1e6;
      const tx = `arb:${l.transactionHash.toLowerCase()}:${parseInt(l.logIndex, 16)}`;
      if (amount >= intent.amount - 0.01) found.push({ tx, payer: intent.payer ?? "", amount });
    }
    scanned = to;
    from = to + 1;
    if (found.length) break;
  }
  return { found, scanned };
}
