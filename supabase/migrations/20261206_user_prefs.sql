-- User settings synced to the account (Clerk user id → one JSON row).
-- `data` maps each browser storage key ("mako:chart:settings:v2", …) to its
-- raw string value, so the app can restore any device exactly.
-- Only the app's server reaches it: anon gets no table access (RLS, no
-- policies) and both functions reject calls without the secret in
-- private.prefs_config (kept apart from the recorder's track token).
create table if not exists public.user_prefs (
  user_id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.user_prefs enable row level security;

create table if not exists private.prefs_config (
  id int primary key default 1 check (id = 1),
  token text not null
);
-- The token row is inserted by hand (not in git); the same value is the
-- MAKO_PREFS_TOKEN env var on Vercel.

create or replace function public.prefs_get(p_token text, p_user text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
begin
  if p_token is null or p_token is distinct from (select token from private.prefs_config where id = 1) then
    raise exception 'unauthorized';
  end if;
  return coalesce((select jsonb_build_object('data', data, 'updated_at', updated_at) from user_prefs where user_id = p_user), '{}'::jsonb);
end $$;

-- Merge-patch: keys in p_set are written, keys in p_del removed. Two devices
-- changing different settings never overwrite each other.
create or replace function public.prefs_patch(p_token text, p_user text, p_set jsonb, p_del text[])
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare v_size int;
begin
  if p_token is null or p_token is distinct from (select token from private.prefs_config where id = 1) then
    raise exception 'unauthorized';
  end if;
  if p_user is null or length(p_user) > 64 then raise exception 'bad user'; end if;
  insert into user_prefs (user_id, data, updated_at)
  values (p_user, coalesce(p_set, '{}'::jsonb) - coalesce(p_del, '{}'::text[]), now())
  on conflict (user_id) do update
    set data = (user_prefs.data || coalesce(p_set, '{}'::jsonb)) - coalesce(p_del, '{}'::text[]),
        updated_at = now();
  select pg_column_size(data) into v_size from user_prefs where user_id = p_user;
  if v_size > 4000000 then raise exception 'too large'; end if;  -- rolls the write back
  return jsonb_build_object('ok', true, 'bytes', v_size);
end $$;

revoke all on function public.prefs_get(text, text) from public;
revoke all on function public.prefs_patch(text, text, jsonb, text[]) from public;
grant execute on function public.prefs_get(text, text) to anon, authenticated;
grant execute on function public.prefs_patch(text, text, jsonb, text[]) to anon, authenticated;
