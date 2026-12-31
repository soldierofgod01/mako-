-- Options levels history (options recorder → later: wall hit-rate on the Volatility card).
-- One row per coin per hour; data = { spot, atm30, moves[1d,1w,1m], walls{near,30d,all}, pain }
-- (walls / pain for BTC and ETH only). ~170 rows/day, a few MB a year.
-- Closed to the public anon key like the other recorded tables (12 Dec): only the
-- server (secret key) reads; the recorder writes through the token-checked function.
create table if not exists public.opt_levels (
  coin text not null,
  t timestamptz not null,
  data jsonb not null,
  primary key (coin, t)
);

alter table public.opt_levels enable row level security;
revoke all on public.opt_levels from anon, authenticated;

create or replace function public.opt_levels_ingest(p_token text, p_rows jsonb)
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
  insert into opt_levels (coin, t, data)
  select r->>'coin', (r->>'t')::timestamptz, r->'data'
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  on conflict (coin, t) do update set data = excluded.data;  -- a rerun in the same hour overwrites
  get diagnostics v_n = row_count;
  return jsonb_build_object('rows', v_n);
end $$;

revoke all on function public.opt_levels_ingest(text, jsonb) from public;
grant execute on function public.opt_levels_ingest(text, jsonb) to anon, authenticated;
