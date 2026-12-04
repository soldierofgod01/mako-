-- Order-book heatmap history (flow recorder → Terminal heatmap).
-- res '1m': one time-averaged book per minute, kept 3 days.
-- res '15m': 15-min rollups, kept 14 days. BTC/ETH/SOL/HYPE.
create table if not exists public.book_heat (
  coin text not null,
  res text not null,
  t timestamptz not null,
  data jsonb not null,
  primary key (coin, res, t)
);
alter table public.book_heat enable row level security;
create policy "public read" on public.book_heat for select to anon, authenticated using (true);

create or replace function public.book_heat_ingest(p_token text, p_rows jsonb)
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
  insert into book_heat (coin, res, t, data)
  select r->>'coin', r->>'res', (r->>'t')::timestamptz, r->'data'
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
  on conflict (coin, res, t) do nothing;  -- overlapping recorder runs
  get diagnostics v_n = row_count;
  delete from book_heat where res = '1m' and t < now() - interval '3 days';
  delete from book_heat where res = '15m' and t < now() - interval '14 days';
  return jsonb_build_object('rows', v_n);
end $$;
grant execute on function public.book_heat_ingest(text, jsonb) to anon, authenticated;
