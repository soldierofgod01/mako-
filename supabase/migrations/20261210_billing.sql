-- ════════════════════════════════════════════════════════════════
-- Billing: who has Pro, until when, and the payments behind it.
-- Same pattern as user_prefs / handles: RLS on with no policies (anon can't
-- touch the tables), and every function checks the secret in
-- private.prefs_config (MAKO_PREFS_TOKEN on Vercel).
--
--   billing_accounts  one row per Clerk user: plan, paid_until, founder seat
--   billing_intents   "I'll pay 19 USDC from 0x… on Hyperliquid/Arbitrum"
--   billing_payments  every credited payment (USDC, manual grant, later Dodo)
--   private.billing_prices / billing_config   prices + founder seat cap
--
-- Prices live here, not in the app, so a tampered request can't lower them.
-- Founder price is kept while subscribed; it lapses after a 7-day gap.
-- ════════════════════════════════════════════════════════════════

create table if not exists public.billing_accounts (
  user_id text primary key,
  plan text not null default 'free' check (plan in ('free', 'founder', 'pro')),
  paid_until timestamptz,
  founder boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.billing_accounts enable row level security;

create table if not exists public.billing_intents (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  network text not null check (network in ('hl', 'arb')),
  payer text not null check (payer ~ '^0x[0-9a-f]{40}$'),
  plan text not null check (plan in ('founder', 'pro')),
  period text not null check (period in ('month', 'year')),
  amount numeric not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours',
  arb_scanned_block bigint,
  status text not null default 'open' check (status in ('open', 'paid', 'cancelled')),
  payment_id bigint
);
alter table public.billing_intents enable row level security;
create index if not exists billing_intents_user on public.billing_intents (user_id, created_at desc);
-- One open intent per payer address per network, so a payment can never match two users.
create unique index if not exists billing_intents_open_payer on public.billing_intents (network, payer) where status = 'open';

create table if not exists public.billing_payments (
  id bigserial primary key,
  user_id text not null,
  source text not null check (source in ('hl', 'arb', 'manual', 'dodo')),
  tx text unique,
  payer text,
  amount numeric,
  plan text not null check (plan in ('free', 'founder', 'pro')),
  period text,
  starts timestamptz,
  ends timestamptz,
  note text,
  created_at timestamptz not null default now()
);
alter table public.billing_payments enable row level security;
create index if not exists billing_payments_user on public.billing_payments (user_id, created_at desc);

create table if not exists private.billing_prices (
  plan text not null,
  period text not null,
  usd numeric not null,
  primary key (plan, period)
);
insert into private.billing_prices (plan, period, usd) values
  ('founder', 'month', 19), ('founder', 'year', 159),
  ('pro', 'month', 29), ('pro', 'year', 249)
on conflict (plan, period) do update set usd = excluded.usd;

create table if not exists private.billing_config (
  id int primary key default 1 check (id = 1),
  founder_open boolean not null default true,
  founder_cap int not null default 100
);
insert into private.billing_config (id) values (1) on conflict (id) do nothing;

-- ─── helpers ─────────────────────────────────────────────────────
-- Founder price applies if the user holds a seat that hasn't lapsed, or a
-- new seat is still available.
create or replace function private.billing_plan_for(p_user text)
returns text
language plpgsql
stable
set search_path to 'public', 'private'
as $$
declare a billing_accounts; c private.billing_config; taken int;
begin
  select * into a from billing_accounts where user_id = p_user;
  if a.founder and (a.paid_until is null or a.paid_until > now() - interval '7 days') then return 'founder'; end if;
  select * into c from private.billing_config where id = 1;
  select count(*) into taken from billing_accounts where founder;
  if c.founder_open and taken < c.founder_cap then return 'founder'; end if;
  return 'pro';
end $$;

create or replace function private.billing_state(p_user text)
returns jsonb
language plpgsql
stable
set search_path to 'public', 'private'
as $$
declare a billing_accounts; i billing_intents; c private.billing_config; taken int; offer text;
begin
  select * into a from billing_accounts where user_id = p_user;
  select * into i from billing_intents where user_id = p_user and status = 'open' and expires_at > now() order by created_at desc limit 1;
  select * into c from private.billing_config where id = 1;
  select count(*) into taken from billing_accounts where founder;
  offer := private.billing_plan_for(p_user);
  return jsonb_build_object(
    'plan', case when a.paid_until > now() then a.plan else 'free' end,
    'paid_until', a.paid_until,
    'founder', coalesce(a.founder, false),
    'offer', offer,
    'prices', (select jsonb_object_agg(period, usd) from private.billing_prices where plan = offer),
    'founder_left', greatest(c.founder_cap - taken, 0),
    'intent', case when i.id is null then null else jsonb_build_object(
      'id', i.id, 'network', i.network, 'payer', i.payer, 'plan', i.plan, 'period', i.period,
      'amount', i.amount, 'created_at', i.created_at, 'expires_at', i.expires_at, 'arb_scanned_block', i.arb_scanned_block
    ) end
  );
end $$;

-- ─── app-facing functions (token-checked) ────────────────────────
create or replace function public.billing_get(p_token text, p_user text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  return private.billing_state(p_user);
end $$;

create or replace function public.billing_intent_create(p_token text, p_user text, p_network text, p_payer text, p_period text, p_arb_block bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare v_payer text := lower(coalesce(p_payer, '')); v_plan text; v_amount numeric;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  if p_user is null or length(p_user) > 64 then raise exception 'bad user'; end if;
  if p_network not in ('hl', 'arb') then raise exception 'bad network'; end if;
  if p_period not in ('month', 'year') then raise exception 'bad period'; end if;
  if v_payer !~ '^0x[0-9a-f]{40}$' then raise exception 'bad address'; end if;
  v_plan := private.billing_plan_for(p_user);
  select usd into v_amount from private.billing_prices where plan = v_plan and period = p_period;
  update billing_intents set status = 'cancelled' where user_id = p_user and status = 'open';
  if exists (select 1 from billing_intents where network = p_network and payer = v_payer and status = 'open' and expires_at > now()) then
    raise exception 'payer in use';
  end if;
  -- Expired open intents for this payer would block the unique index.
  update billing_intents set status = 'cancelled' where network = p_network and payer = v_payer and status = 'open';
  insert into billing_intents (user_id, network, payer, plan, period, amount, arb_scanned_block)
  values (p_user, p_network, v_payer, v_plan, p_period, v_amount, p_arb_block);
  return private.billing_state(p_user);
end $$;

create or replace function public.billing_intent_cancel(p_token text, p_user text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  update billing_intents set status = 'cancelled' where user_id = p_user and status = 'open';
  return private.billing_state(p_user);
end $$;

create or replace function public.billing_intent_scanned(p_token text, p_intent uuid, p_block bigint)
returns void
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  update billing_intents set arb_scanned_block = greatest(coalesce(arb_scanned_block, 0), p_block) where id = p_intent and status = 'open';
end $$;

-- Credit a detected on-chain payment to an open intent. Idempotent on tx.
-- Extends from whichever is later: now or the current paid_until.
create or replace function public.billing_pay(p_token text, p_intent uuid, p_tx text, p_payer text, p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare i billing_intents; a billing_accounts; v_start timestamptz; v_end timestamptz; v_pid bigint;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  select * into i from billing_intents where id = p_intent for update;
  if i.id is null then raise exception 'no intent'; end if;
  if exists (select 1 from billing_payments where tx = p_tx) then return private.billing_state(i.user_id); end if;
  if i.status <> 'open' then raise exception 'intent closed'; end if;
  if lower(p_payer) <> i.payer then raise exception 'payer mismatch'; end if;
  if p_amount < i.amount - 0.01 then raise exception 'underpaid'; end if;
  select * into a from billing_accounts where user_id = i.user_id for update;
  v_start := greatest(now(), coalesce(a.paid_until, now()));
  v_end := v_start + case when i.period = 'year' then interval '1 year' else interval '1 month' end;
  insert into billing_payments (user_id, source, tx, payer, amount, plan, period, starts, ends)
  values (i.user_id, i.network, p_tx, i.payer, p_amount, i.plan, i.period, v_start, v_end)
  returning id into v_pid;
  insert into billing_accounts (user_id, plan, paid_until, founder, updated_at)
  values (i.user_id, i.plan, v_end, i.plan = 'founder', now())
  on conflict (user_id) do update set plan = excluded.plan, paid_until = excluded.paid_until,
    founder = billing_accounts.founder or excluded.founder, updated_at = now();
  update billing_intents set status = 'paid', payment_id = v_pid where id = i.id;
  return private.billing_state(i.user_id) || jsonb_build_object('credited', true);
end $$;

-- ─── admin (the app only calls these for MAKO_ADMIN_EMAILS) ──────
-- Set a plan by hand: p_until null + plan 'free' revokes.
create or replace function public.billing_admin_set(p_token text, p_user text, p_plan text, p_until timestamptz, p_founder boolean, p_note text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  if p_plan not in ('free', 'founder', 'pro') then raise exception 'bad plan'; end if;
  if p_user is null or length(p_user) > 64 then raise exception 'bad user'; end if;
  insert into billing_accounts (user_id, plan, paid_until, founder, updated_at)
  values (p_user, p_plan, case when p_plan = 'free' then null else p_until end, coalesce(p_founder, p_plan = 'founder'), now())
  on conflict (user_id) do update set plan = excluded.plan, paid_until = excluded.paid_until,
    founder = coalesce(p_founder, billing_accounts.founder or excluded.founder), updated_at = now();
  insert into billing_payments (user_id, source, plan, ends, note)
  values (p_user, 'manual', p_plan, p_until, left(p_note, 300));
  return private.billing_state(p_user);
end $$;

create or replace function public.billing_admin_list(p_token text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  return jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.updated_at desc) from (select * from billing_accounts order by updated_at desc limit 200) a), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc) from (select * from billing_payments order by created_at desc limit 100) p), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc) from (select * from billing_intents where status = 'open' and expires_at > now() order by created_at desc limit 100) i), '[]'::jsonb),
    'config', (select to_jsonb(c) from private.billing_config c where id = 1)
  );
end $$;

revoke all on function public.billing_get(text, text) from public;
revoke all on function public.billing_intent_create(text, text, text, text, text, bigint) from public;
revoke all on function public.billing_intent_cancel(text, text) from public;
revoke all on function public.billing_intent_scanned(text, uuid, bigint) from public;
revoke all on function public.billing_pay(text, uuid, text, text, numeric) from public;
revoke all on function public.billing_admin_set(text, text, text, timestamptz, boolean, text) from public;
revoke all on function public.billing_admin_list(text) from public;
grant execute on function public.billing_get(text, text) to anon;
grant execute on function public.billing_intent_create(text, text, text, text, text, bigint) to anon;
grant execute on function public.billing_intent_cancel(text, text) to anon;
grant execute on function public.billing_intent_scanned(text, uuid, bigint) to anon;
grant execute on function public.billing_pay(text, uuid, text, text, numeric) to anon;
grant execute on function public.billing_admin_set(text, text, text, timestamptz, boolean, text) to anon;
grant execute on function public.billing_admin_list(text) to anon;
