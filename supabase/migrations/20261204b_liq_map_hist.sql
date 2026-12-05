-- Liquidation map history (heatmap over time). One row per coin per 5 min,
-- biggest ~30 coins only, coarse 0.2% rows within ±20% of mark. Kept 7 days.
create table if not exists public.liq_map_hist (
  coin text not null,
  t timestamptz not null,
  data jsonb not null,
  primary key (coin, t)
);
alter table public.liq_map_hist enable row level security;
create policy "public read" on public.liq_map_hist for select to anon, authenticated using (true);

drop function if exists public.liq_ingest(text, jsonb);
create or replace function public.liq_ingest(p_token text, p_rows jsonb, p_hist jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare v_n int; v_h int := 0;
begin
  if p_token is null or p_token is distinct from (select token from private.track_config where id = 1) then
    raise exception 'unauthorized';
  end if;
  insert into liq_map (coin, t, data)
  select r->>'coin', (r->>'t')::timestamptz, r->'data'
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  on conflict (coin) do update set t = excluded.t, data = excluded.data
  where liq_map.t <= excluded.t;
  get diagnostics v_n = row_count;
  if p_hist is not null then
    insert into liq_map_hist (coin, t, data)
    select r->>'coin', (r->>'t')::timestamptz, r->'data'
    from jsonb_array_elements(p_hist) r
    on conflict (coin, t) do nothing;  -- overlapping runs write the same 5-min slot once
    get diagnostics v_h = row_count;
    delete from liq_map_hist where t < now() - interval '7 days';
  end if;
  delete from liq_map where t < now() - interval '1 day';
  return jsonb_build_object('rows', v_n, 'hist', v_h);
end $$;
grant execute on function public.liq_ingest(text, jsonb, jsonb) to anon, authenticated;

-- 5 Dec: thinned reads for long ranges.
create or replace function public.liq_hist_get(p_coin text, p_from timestamptz, p_every_min int default 5)
returns table (t timestamptz, data jsonb)
language sql stable security definer set search_path to 'public'
as $$
  select h.t, h.data from liq_map_hist h
  where h.coin = p_coin and h.t >= p_from
    and (extract(epoch from h.t)::bigint / 60) % greatest(p_every_min, 5) = 0
  order by h.t
  limit 2100;
$$;
grant execute on function public.liq_hist_get(text, timestamptz, int) to anon, authenticated;
