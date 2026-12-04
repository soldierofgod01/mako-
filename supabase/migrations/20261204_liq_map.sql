-- Liquidation map (wallet recorder → Terminal chart).
-- One row per coin, overwritten every ~2 min; no history kept, so the table
-- stays a few MB. Row "__meta" holds the recorder's status.
create table if not exists public.liq_map (
  coin text primary key,
  t timestamptz not null,
  data jsonb not null
) with (fillfactor = 50);

alter table public.liq_map enable row level security;
create policy "public read" on public.liq_map for select to anon, authenticated using (true);

create or replace function public.liq_ingest(p_token text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare v_n int;
begin
  if p_token is null or p_token is distinct from (select token from private.track_config where id = 1) then
    raise exception 'unauthorized';
  end if;
  insert into liq_map (coin, t, data)
  select r->>'coin', (r->>'t')::timestamptz, r->'data'
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  on conflict (coin) do update set t = excluded.t, data = excluded.data
  where liq_map.t <= excluded.t;  -- overlapping runs: newest wins
  get diagnostics v_n = row_count;
  -- Coins nobody holds any more (delisted) fall out after a day.
  delete from liq_map where t < now() - interval '1 day';
  return jsonb_build_object('rows', v_n);
end $$;

create or replace function public.liq_heartbeat()
returns jsonb
language sql
stable security definer
set search_path to 'public'
as $$
  select jsonb_build_object('age_s', extract(epoch from now() - max(t))::int)
  from liq_map where coin = '__meta';
$$;

grant execute on function public.liq_ingest(text, jsonb) to anon, authenticated;
grant execute on function public.liq_heartbeat() to anon, authenticated;
