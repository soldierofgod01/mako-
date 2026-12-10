-- ════════════════════════════════════════════════════════════════
-- Billing: NOWPayments checkout (network 'np').
-- A NOWPayments payment is matched by its order id (= intent id), not by
-- the payer's address, so payer becomes optional and the hosted invoice's
-- id/url are stored on the intent. A payment that arrives for an intent the
-- user later cancelled is still credited (the money did arrive).
-- billing_pay now also returns user_id so the webhook can update Clerk.
-- ════════════════════════════════════════════════════════════════

alter table public.billing_intents drop constraint if exists billing_intents_network_check;
alter table public.billing_intents add constraint billing_intents_network_check check (network in ('hl', 'arb', 'np'));
alter table public.billing_intents alter column payer drop not null;
alter table public.billing_intents drop constraint if exists billing_intents_payer_check;
alter table public.billing_intents add constraint billing_intents_payer_check check (payer is null or payer ~ '^0x[0-9a-f]{40}$');
alter table public.billing_intents add column if not exists ext_id text;
alter table public.billing_intents add column if not exists ext_url text;

alter table public.billing_payments drop constraint if exists billing_payments_source_check;
alter table public.billing_payments add constraint billing_payments_source_check check (source in ('hl', 'arb', 'np', 'manual', 'dodo'));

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
      'amount', i.amount, 'created_at', i.created_at, 'expires_at', i.expires_at,
      'arb_scanned_block', i.arb_scanned_block, 'ext_url', i.ext_url
    ) end
  );
end $$;

create or replace function public.billing_intent_create(p_token text, p_user text, p_network text, p_payer text, p_period text, p_arb_block bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare v_payer text := nullif(lower(coalesce(p_payer, '')), ''); v_plan text; v_amount numeric;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  if p_user is null or length(p_user) > 64 then raise exception 'bad user'; end if;
  if p_network not in ('hl', 'arb', 'np') then raise exception 'bad network'; end if;
  if p_period not in ('month', 'year') then raise exception 'bad period'; end if;
  if p_network = 'np' then
    v_payer := null;
  elsif v_payer is null or v_payer !~ '^0x[0-9a-f]{40}$' then
    raise exception 'bad address';
  end if;
  v_plan := private.billing_plan_for(p_user);
  select usd into v_amount from private.billing_prices where plan = v_plan and period = p_period;
  update billing_intents set status = 'cancelled' where user_id = p_user and status = 'open';
  if v_payer is not null then
    if exists (select 1 from billing_intents where network = p_network and payer = v_payer and status = 'open' and expires_at > now()) then
      raise exception 'payer in use';
    end if;
    update billing_intents set status = 'cancelled' where network = p_network and payer = v_payer and status = 'open';
  end if;
  insert into billing_intents (user_id, network, payer, plan, period, amount, arb_scanned_block)
  values (p_user, p_network, v_payer, v_plan, p_period, v_amount, p_arb_block);
  return private.billing_state(p_user);
end $$;

-- Store the hosted invoice for an intent (NOWPayments).
create or replace function public.billing_intent_ext(p_token text, p_user text, p_intent uuid, p_ext_id text, p_ext_url text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  update billing_intents set ext_id = left(p_ext_id, 80), ext_url = left(p_ext_url, 400)
  where id = p_intent and user_id = p_user and status = 'open';
  return private.billing_state(p_user);
end $$;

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
  if exists (select 1 from billing_payments where tx = p_tx) then
    return private.billing_state(i.user_id) || jsonb_build_object('user_id', i.user_id);
  end if;
  if i.status = 'paid' then raise exception 'intent closed'; end if;
  if i.payer is not null and lower(coalesce(p_payer, '')) <> i.payer then raise exception 'payer mismatch'; end if;
  if p_amount is null or p_amount < i.amount - 0.01 then raise exception 'underpaid'; end if;
  select * into a from billing_accounts where user_id = i.user_id for update;
  v_start := greatest(now(), coalesce(a.paid_until, now()));
  v_end := v_start + case when i.period = 'year' then interval '1 year' else interval '1 month' end;
  insert into billing_payments (user_id, source, tx, payer, amount, plan, period, starts, ends)
  values (i.user_id, i.network, p_tx, coalesce(i.payer, lower(p_payer)), p_amount, i.plan, i.period, v_start, v_end)
  returning id into v_pid;
  insert into billing_accounts (user_id, plan, paid_until, founder, updated_at)
  values (i.user_id, i.plan, v_end, i.plan = 'founder', now())
  on conflict (user_id) do update set plan = excluded.plan, paid_until = excluded.paid_until,
    founder = billing_accounts.founder or excluded.founder, updated_at = now();
  update billing_intents set status = 'paid', payment_id = v_pid where id = i.id;
  return private.billing_state(i.user_id) || jsonb_build_object('credited', true, 'user_id', i.user_id);
end $$;

revoke all on function public.billing_intent_ext(text, text, uuid, text, text) from public;
grant execute on function public.billing_intent_ext(text, text, uuid, text, text) to anon;
