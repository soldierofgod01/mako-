// ════════════════════════════════════════════════════════════════
// Options-levels recorder — GitHub Actions BACKUP (options-recorder.yml).
// The main path is /api/track/options, called hourly by Supabase pg_cron;
// GitHub ran this hourly schedule only every 4–6h. Same code (src/lib/vol/record.ts),
// same table; rows are per hour and upserted, so both writers can run.
//
// Usage:  TRACK_TOKEN=… npx tsx recorder/options.ts
//         OPT_DRY_RUN=1 npx tsx recorder/options.ts   (logs, writes nothing)
// ════════════════════════════════════════════════════════════════
import { collectOptRows } from "../src/lib/vol/record";
import { supabaseRpc } from "../src/lib/track/supabase";

const DRY_RUN = process.env.OPT_DRY_RUN === "1";
const TOKEN = process.env.TRACK_TOKEN ?? "";

async function main() {
  if (!TOKEN && !DRY_RUN) throw new Error("TRACK_TOKEN missing");
  const rows = await collectOptRows(Date.now(), (m) => console.log(m));
  if (!rows.length) throw new Error("nothing recorded (Deribit unreachable?)");
  for (const row of rows) console.log(row.coin, JSON.stringify(row.data).slice(0, 160));
  if (DRY_RUN) return;
  const res = await supabaseRpc<{ rows: number }>("opt_levels_ingest", { p_token: TOKEN, p_rows: rows });
  console.log(`wrote ${res.rows} rows`);
}

main().catch((e) => { console.error(e); process.exit(1); });
