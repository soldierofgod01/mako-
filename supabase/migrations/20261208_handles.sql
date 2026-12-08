-- Unique @handles. One handle per Clerk user, one user per handle.
-- Handles are stored lower-case, so @Sid and @sid are the same handle.
-- Same access model as user_prefs: RLS on with no policies, and every
-- function checks the secret in private.prefs_config.
create schema if not exists private;

create table if not exists public.handles (
  handle text primary key check (handle = lower(handle)),
  user_id text not null unique,
  claimed_at timestamptz not null default now()
);
alter table public.handles enable row level security;

-- A dropped handle waits 7 days before anyone else can take it
-- (its previous owner can take it back at any time).
create table if not exists public.handle_released (
  handle text primary key,
  user_id text not null,
  released_at timestamptz not null default now()
);
alter table public.handle_released enable row level security;

-- Reserved handles. email null = nobody can claim it; otherwise only a
-- signed-in user whose verified email matches (works on any Clerk instance).
create table if not exists private.handle_reserved (
  handle text primary key,
  email text
);
insert into private.handle_reserved (handle, email) values
  ('s', 'siddhanth.nambiar23@gmail.com'),
  ('sid', 'siddhanth.nambiar23@gmail.com'),
  ('mako', null), ('makoapp', null), ('admin', null), ('administrator', null), ('support', null),
  ('help', null), ('official', null), ('staff', null), ('team', null), ('mod', null),
  ('moderator', null), ('syndicate', null), ('thesyndicate', null), ('root', null),
  ('system', null), ('api', null), ('settings', null), ('security', null), ('billing', null),
  ('hyperliquid', null), ('null', null), ('undefined', null), ('anonymous', null), ('me', null)
on conflict (handle) do nothing;

-- 'ok' | 'mine' | 'invalid' | 'reserved' | 'taken' | 'cooldown'
create or replace function private.handle_status(p_user text, p_handle text, p_email text)
returns text
language plpgsql
stable
set search_path to 'public', 'private'
as $$
declare h text := lower(coalesce(p_handle, '')); r_email text; r_found boolean;
begin
  select true, email into r_found, r_email from private.handle_reserved where handle = h;
  if r_found then
    if r_email is null or p_email is null or lower(p_email) <> lower(r_email) then return 'reserved'; end if;
    if h !~ '^[a-z0-9_]{1,20}$' then return 'invalid'; end if;  -- owner may hold short reserved ones
  elsif h !~ '^[a-z0-9_]{3,20}$' then
    return 'invalid';
  end if;
  if exists (select 1 from handles where handle = h and user_id = p_user) then return 'mine'; end if;
  if exists (select 1 from handles where handle = h) then return 'taken'; end if;
  if exists (select 1 from handle_released where handle = h and user_id <> p_user and released_at > now() - interval '7 days') then
    return 'cooldown';
  end if;
  return 'ok';
end $$;

create or replace function private.prefs_token_ok(p_token text)
returns boolean
language sql
stable
set search_path to 'private'
as $$ select p_token is not null and p_token is not distinct from (select token from private.prefs_config where id = 1) $$;

create or replace function public.handle_get(p_token text, p_user text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  return jsonb_build_object('handle', (select handle from handles where user_id = p_user));
end $$;

create or replace function public.handle_check(p_token text, p_user text, p_handle text, p_email text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  return jsonb_build_object('status', private.handle_status(p_user, p_handle, p_email));
end $$;

-- Claim (or switch to) a handle. The old handle goes into the 7-day hold.
create or replace function public.handle_claim(p_token text, p_user text, p_handle text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare h text := lower(coalesce(p_handle, '')); st text; old text;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  if p_user is null or length(p_user) > 64 then raise exception 'bad user'; end if;
  st := private.handle_status(p_user, h, p_email);
  if st = 'mine' then return jsonb_build_object('status', 'ok', 'handle', h); end if;
  if st <> 'ok' then return jsonb_build_object('status', st); end if;
  select handle into old from handles where user_id = p_user;
  begin
    if old is not null then
      delete from handles where user_id = p_user;
      insert into handle_released (handle, user_id, released_at) values (old, p_user, now())
        on conflict (handle) do update set user_id = excluded.user_id, released_at = excluded.released_at;
    end if;
    delete from handle_released where handle = h;
    insert into handles (handle, user_id) values (h, p_user);
  exception when unique_violation then
    return jsonb_build_object('status', 'taken');  -- someone got it a moment earlier; nothing changed
  end;
  return jsonb_build_object('status', 'ok', 'handle', h);
end $$;

create or replace function public.handle_release(p_token text, p_user text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare old text;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  delete from handles where user_id = p_user returning handle into old;
  if old is not null then
    insert into handle_released (handle, user_id, released_at) values (old, p_user, now())
      on conflict (handle) do update set user_id = excluded.user_id, released_at = excluded.released_at;
  end if;
  return jsonb_build_object('status', 'ok');
end $$;

revoke all on function public.handle_get(text, text) from public;
revoke all on function public.handle_check(text, text, text, text) from public;
revoke all on function public.handle_claim(text, text, text, text) from public;
revoke all on function public.handle_release(text, text) from public;
grant execute on function public.handle_get(text, text) to anon, authenticated;
grant execute on function public.handle_check(text, text, text, text) to anon, authenticated;
grant execute on function public.handle_claim(text, text, text, text) to anon, authenticated;
grant execute on function public.handle_release(text, text) to anon, authenticated;
