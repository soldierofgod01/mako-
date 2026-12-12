-- 12 Dec 2026: close Mako's recorded data to the public anon key.
--
-- Before: the anon key (public by design, and in the public repo) could read
-- every recorded table (liq map, book heat, flow, market/track snapshots) and
-- call the read functions, which skipped both Mako's login and the Pro gating.
--
-- After: only the server (SUPABASE_SECRET_KEY = service_role, set in Vercel)
-- reads. The anon key keeps exactly what the public parts need:
--   • waitlist INSERT (landing page form)
--   • token-checked functions (*_ingest, billing_*, handle_*, prefs_*), which
--     reject any call without the secret token stored in Postgres
--   • flow_heartbeat / liq_heartbeat (the recorders' "is a run alive" check;
--     returns one age in seconds)
--
-- Apply only after the app is reading with the secret key, or the live app's
-- data routes break.

begin;

-- 1. Drop the public-read policies.
drop policy if exists "public read" on public.book_heat;
drop policy if exists "public read" on public.flow_bars;
drop policy if exists "public read" on public.flow_bias;
drop policy if exists "public read" on public.liq_map;
drop policy if exists "public read" on public.liq_map_hist;
drop policy if exists "public read" on public.market_snapshots;
drop policy if exists "public read" on public.track_snapshots;
-- Unused Trackr-era tables.
drop policy if exists smart_wallets_public_read on public.smart_wallets;
drop policy if exists token_prices_public_read on public.token_prices;
drop policy if exists tokens_public_read on public.tokens;

-- 2. Revoke table/view privileges from the public roles (also hides them from
--    the GraphQL schema). Views matter: track_graded runs as its owner and
--    would otherwise read track_snapshots past RLS.
do $$
declare r record;
begin
  for r in
    select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm') and c.relname <> 'waitlist'
  loop
    execute format('revoke all on public.%I from anon, authenticated', r.relname);
  end loop;
end $$;

-- waitlist: insert only, as before.
revoke all on public.waitlist from anon, authenticated;
grant insert on public.waitlist to anon;

-- 3. Read functions: server only.
revoke execute on function
  public.cohort_history(text),
  public.flow_history(text, integer, timestamptz),
  public.flow_stats(),
  public.liq_hist_get(text, timestamptz, integer),
  public.market_changes(),
  public.market_history(text, integer),
  public.screener_history(),
  public.signal_mkt_ret(timestamptz, interval),
  public.signal_stats(),
  public.track_stats()
from public, anon, authenticated;

grant execute on function
  public.cohort_history(text),
  public.flow_history(text, integer, timestamptz),
  public.flow_stats(),
  public.liq_hist_get(text, timestamptz, integer),
  public.market_changes(),
  public.market_history(text, integer),
  public.screener_history(),
  public.signal_mkt_ret(timestamptz, interval),
  public.signal_stats(),
  public.track_stats()
to service_role;

-- 4. New tables and functions are not public by default from now on.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
-- So a new function the recorders call (anon key) needs an explicit
-- `grant execute ... to anon` in its migration, like the ingest functions.

commit;
