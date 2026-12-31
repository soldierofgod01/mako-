-- Last 70 minutes for one coin, for the Terminal's flow card (/api/flow/recent).
-- A minute is returned only if a recorder covered this coin then: the coin has a bar, or the all-coin
-- recorder was writing (more than 30 coins in that minute; the flow recorder alone has 20 at most).
create or replace function public.flow_recent(p_coin text)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select jsonb_build_object(
    'minutes', coalesce((select jsonb_agg(jsonb_build_array(extract(epoch from t)::bigint * 1000, round(b::numeric), round(s::numeric), n) order by t)
      from (
        select t, coalesce(sum(buy_usd) filter (where coin = p_coin), 0) b, coalesce(sum(sell_usd) filter (where coin = p_coin), 0) s,
               coalesce(sum(trades) filter (where coin = p_coin), 0) n
        from flow_bars where t >= date_trunc('minute', now()) - interval '70 minutes'
        group by t having bool_or(coin = p_coin) or count(*) > 30
      ) m), '[]'::jsonb),
    'oi', coalesce((select jsonb_agg(jsonb_build_array(extract(epoch from t)::bigint * 1000, px, oi, funding_hourly) order by t)
      from market_snapshots where coin = p_coin and t >= now() - interval '70 minutes' and px > 0 and oi > 0), '[]'::jsonb)
  );
$function$;
revoke all on function public.flow_recent(text) from public, anon, authenticated;
grant execute on function public.flow_recent(text) to service_role;
