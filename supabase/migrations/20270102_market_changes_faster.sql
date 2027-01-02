-- market_changes(): same rows, about 10x faster (1,021 ms -> 88 ms). Applied 2 Jan 2027 as
-- market_changes_faster_20270102. The old version read every coin's whole history twice and
-- sorted all ~357k rows to find the latest one per coin. Permissions unchanged (service_role only).
-- Undo: run the "previous version" at the bottom.
create or replace function public.market_changes()
 returns table(coin text, t timestamp with time zone, px double precision, oi double precision, px_15m double precision, px_1h double precision, px_4h double precision, oi_1h double precision, oi_4h double precision, oi_24h double precision, vol_avg double precision, history_minutes integer)
 language sql
 stable
 set search_path to 'public'
as $function$
  with recursive coins as (
    (select s.coin from market_snapshots s order by s.coin limit 1)
    union all
    select (select s.coin from market_snapshots s where s.coin > c.coin order by s.coin limit 1)
    from coins c where c.coin is not null
  ),
  latest as (
    select l.* from coins c
    cross join lateral (select s.coin, s.t, s.px, s.oi from market_snapshots s where s.coin = c.coin order by s.t desc limit 1) l
    where c.coin is not null
  ),
  stats as (
    select s.coin, avg(s.volume24h) as vol_avg, min(s.t) as first_t from market_snapshots s group by s.coin
  )
  select l.coin, l.t, l.px, l.oi, a.px, b.px, d.px, b.oi, d.oi, e.oi, st.vol_avg,
    (extract(epoch from (l.t - st.first_t)) / 60)::int
  from latest l
  join stats st on st.coin = l.coin
  left join lateral (select s.px from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '15 minutes' order by s.t desc limit 1) a on true
  left join lateral (select s.px, s.oi from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '1 hour' order by s.t desc limit 1) b on true
  left join lateral (select s.px, s.oi from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '4 hours' order by s.t desc limit 1) d on true
  left join lateral (select s.oi from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '24 hours' order by s.t desc limit 1) e on true;
$function$;

-- Previous version:
-- create or replace function public.market_changes()
--  returns table(coin text, t timestamp with time zone, px double precision, oi double precision, px_15m double precision, px_1h double precision, px_4h double precision, oi_1h double precision, oi_4h double precision, oi_24h double precision, vol_avg double precision, history_minutes integer)
--  language sql stable set search_path to 'public' as $function$
--   with latest as (
--     select distinct on (coin) coin, t, px, oi from market_snapshots order by coin, t desc
--   )
--   select l.coin, l.t, l.px, l.oi,
--     (select px from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '15 minutes' order by s.t desc limit 1),
--     (select px from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '1 hour' order by s.t desc limit 1),
--     (select px from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '4 hours' order by s.t desc limit 1),
--     (select oi from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '1 hour' order by s.t desc limit 1),
--     (select oi from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '4 hours' order by s.t desc limit 1),
--     (select oi from market_snapshots s where s.coin = l.coin and s.t <= l.t - interval '24 hours' order by s.t desc limit 1),
--     (select avg(volume24h) from market_snapshots s where s.coin = l.coin),
--     (extract(epoch from (l.t - (select min(t) from market_snapshots s where s.coin = l.coin))) / 60)::int
--   from latest l;
-- $function$;
