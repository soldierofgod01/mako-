-- Lock the recorded data (2026-12-10). The anon key is public (it's in the
-- repo), so "public read" policies let anyone pull Mako's recorded order flow,
-- OI history, positioning and heatmap data straight from Supabase.
-- From now on only the server (service role, key in a Vercel env var) reads.
-- RUN ONLY AFTER the app is deployed with SUPABASE_SERVICE_ROLE_KEY set.
-- The recorders keep working: they only call token-checked ingest functions
-- and the heartbeat functions, which stay open to anon.

do $$
declare t text;
begin
  foreach t in array array['track_snapshots','flow_bias','market_snapshots','flow_bars','liq_map','liq_map_hist','book_heat'] loop
    execute format('drop policy if exists "public read" on public.%I', t);
    execute format('revoke select on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Tables the app never reads from the browser.
revoke select on public.smart_wallets, public.tokens, public.token_prices, public.trade_plans,
  public.user_alerts, public.user_positions, public.user_prefs, public.user_profiles,
  public.user_wallets, public.user_watchlist, public.handles, public.handle_released,
  public.signal_events, public.signal_state, public.bt_bars, public.bt_funding from anon, authenticated;
revoke select on public.track_graded from anon, authenticated;

-- Read functions: server only.
revoke execute on function public.flow_history(text, integer, timestamptz) from public, anon, authenticated;
revoke execute on function public.liq_hist_get(text, timestamptz, integer) from public, anon, authenticated;
revoke execute on function public.signal_stats() from public, anon, authenticated;
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('market_changes','market_history','cohort_history','flow_stats','track_stats') loop
    execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

-- Prefs and handle functions are token-checked and called by the server only.
revoke execute on function public.prefs_get(text, text), public.prefs_patch(text, text, jsonb, text[]),
  public.handle_get(text, text), public.handle_check(text, text, text, text),
  public.handle_claim(text, text, text, text), public.handle_release(text, text) from public, anon, authenticated;

-- Make sure the server role keeps access whatever the revokes above removed.
grant select on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
