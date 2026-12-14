// Minimal Supabase REST client (no SDK).
//
// Keys:
// • SUPABASE_SECRET_KEY (Vercel env, server-only, never sent to the browser):
//   used by the app's API routes for every read. Recorded tables and read
//   functions are closed to the public anon key, so the data is only reachable
//   through Mako's own (signed-in, approved, Pro-gated) API.
// • The anon key (public by design): used by the GitHub Actions recorders,
//   which only call token-checked *_ingest functions and the heartbeats.
const SUPABASE_URL = process.env.SUPABASE_URL ?? "https://ishdsajdymoltebgrtoz.supabase.co";
const SUPABASE_ANON_KEY =
  process.env.SUPABASE_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlzaGRzYWpkeW1vbHRlYmdydG96Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU4OTY3MDMsImV4cCI6MjA5MTQ3MjcwM30.x3FY72qlOqaPLc4r2QiW_QkfRW-bc5oMooPQ53U_tII";
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY || SUPABASE_ANON_KEY;

// New-style keys (sb_secret_… / sb_publishable_…) go in the apikey header only;
// legacy JWT keys also go in Authorization.
function headers(): Record<string, string> {
  const h: Record<string, string> = { apikey: SUPABASE_KEY };
  if (!SUPABASE_KEY.startsWith("sb_")) h.Authorization = `Bearer ${SUPABASE_KEY}`;
  return h;
}

let logged = false;
function logKeyOnce() {
  if (logged) return;
  logged = true;
  // Never logs the key itself, only which kind is in use (checked after deploys).
  console.log(`supabase: using ${process.env.SUPABASE_SECRET_KEY ? "secret" : "anon"} key`);
}

export async function supabaseRpc<T = unknown>(fn: string, args: object, query = ""): Promise<T> {
  logKeyOnce();
  // `query` = PostgREST params on the result set (order / limit / offset); responses are capped at 1000 rows.
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}${query ? `?${query}` : ""}`, {
    method: "POST",
    headers: { ...headers(), "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`supabase ${fn} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<T>;
}

/** Read a table through PostgREST (needs the secret key once public reads are closed). */
export async function supabaseSelect<T = unknown>(table: string, query: string): Promise<T> {
  logKeyOnce();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: headers(),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`supabase ${table} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json() as Promise<T>;
}
