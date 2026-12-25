-- 25 Dec 2026: flow bars for every perp, written by the wallet recorder (recorder/bars.ts).
--  • private.recorder_beat — one row per writer. flow_heartbeat() used max(t) of flow_bars; with a
--    second writer in that table a dead flow recorder would have looked alive.
--  • flow_bars_ingest() — bars only. The flow recorder's rows win (on conflict do nothing).
--  • flow_history() — a quiet coin (no trade for 15 min) still counts as recorded while the
--    all-coin writer is alive.
create table if not exists private.recorder_beat (name text primary key, t timestamptz not null);
alter table private.recorder_beat enable row level security;
revoke all on private.recorder_beat from public, anon, authenticated;
insert into private.recorder_beat (name, t) select 'flow', coalesce(max(t), 'epoch') from public.flow_bars
on conflict (name) do nothing;

create or replace function public.flow_ingest(p_token text, p_bias jsonb, p_bars jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare v_b int; v_r int;
begin
  if p_token is null or p_token is distinct from (select token from private.track_config where id = 1) then
    raise exception 'unauthorized';
  end if;
  insert into flow_bias (t, coin, horizon, raw, score, direction, coverage, px, mid, sig)
  select (r->>'t')::timestamptz, r->>'coin', r->>'horizon', (r->>'raw')::int, (r->>'score')::int,
         r->>'direction', (r->>'coverage')::real, (r->>'px')::float8,
         nullif(r->>'mid', '')::float8, r->'sig'
  from jsonb_array_elements(coalesce(p_bias, '[]'::jsonb)) r
  on conflict (coin, horizon, t) do nothing;
  get diagnostics v_b = row_count;
  insert into flow_bars (t, coin, buy_usd, sell_usd, trades, o, h, l, c)
  select (r->>'t')::timestamptz, r->>'coin', (r->>'buy')::float8, (r->>'sell')::float8, (r->>'n')::int,
         (r->>'o')::float8, (r->>'h')::float8, (r->>'l')::float8, (r->>'c')::float8
  from jsonb_array_elements(coalesce(p_bars, '[]'::jsonb)) r
  on conflict (coin, t) do nothing;
  get diagnostics v_r = row_count;
  insert into recorder_beat (name, t)
  select 'flow', max((r->>'t')::timestamptz) from jsonb_array_elements(coalesce(p_bars, '[]'::jsonb)) r having count(*) > 0
  on conflict (name) do update set t = greatest(recorder_beat.t, excluded.t);
  delete from flow_bias where t < now() - interval '45 days' and horizon not in ('rg1h', 'rg4h');
  delete from flow_bars where t < now() - interval '30 days';
  return jsonb_build_object('bias', v_b, 'bars', v_r);
end $function$;

create or replace function public.flow_heartbeat()
 returns jsonb language sql stable security definer set search_path to 'public', 'private'
as $function$
  select jsonb_build_object('age_s', extract(epoch from now() - max(t))::int - 60)
  from recorder_beat where name = 'flow';
$function$;

create or replace function public.flow_bars_ingest(p_token text, p_bars jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'private'
as $function$
declare v_r int;
begin
  if p_token is null or p_token is distinct from (select token from private.track_config where id = 1) then
    raise exception 'unauthorized';
  end if;
  insert into flow_bars (t, coin, buy_usd, sell_usd, trades, o, h, l, c)
  select (r->>'t')::timestamptz, r->>'coin', (r->>'buy')::float8, (r->>'sell')::float8, (r->>'n')::int,
         (r->>'o')::float8, (r->>'h')::float8, (r->>'l')::float8, (r->>'c')::float8
  from jsonb_array_elements(coalesce(p_bars, '[]'::jsonb)) r
  on conflict (coin, t) do nothing;
  get diagnostics v_r = row_count;
  insert into recorder_beat (name, t)
  select 'all', max((r->>'t')::timestamptz) from jsonb_array_elements(coalesce(p_bars, '[]'::jsonb)) r having count(*) > 0
  on conflict (name) do update set t = greatest(recorder_beat.t, excluded.t);
  return jsonb_build_object('bars', v_r);
end $function$;
revoke all on function public.flow_bars_ingest(text, jsonb) from public;
grant execute on function public.flow_bars_ingest(text, jsonb) to anon, service_role;

create or replace function public.flow_history(p_coin text, p_bucket_s integer, p_since timestamp with time zone)
 returns jsonb language sql stable security definer set search_path to 'public', 'private'
as $function$
  select jsonb_build_object(
    'recorded', exists (select 1 from flow_bars where coin = p_coin and t > now() - interval '15 minutes')
      or (exists (select 1 from flow_bars where coin = p_coin)
          and exists (select 1 from recorder_beat where name = 'all' and t > now() - interval '15 minutes')),
    'since', (select min(t) from flow_bars where coin = p_coin),
    'bars', coalesce((select jsonb_agg(jsonb_build_array(extract(epoch from b)::bigint * 1000, round(buy::numeric, 0), round(sell::numeric, 0)) order by b)
      from (
        select to_timestamp(floor(extract(epoch from t) / p_bucket_s) * p_bucket_s) b, sum(buy_usd) buy, sum(sell_usd) sell
        from flow_bars where coin = p_coin and t >= greatest(p_since, now() - interval '30 days')
        group by 1
      ) x), '[]'::jsonb)
  );
$function$;
