-- ════════════════════════════════════════════════════════════════
-- Billing: card payments through Dodo (auto-renewing subscriptions).
--
-- Crypto stays prepaid (an intent per payment). Cards are different: Dodo
-- charges the card every period and tells Mako by webhook. Each webhook
-- carries the subscription's next billing date; Pro runs to that date plus
-- one day of grace, so a card that fails at renewal simply lapses.
--
-- billing_accounts gains the Dodo customer/subscription for the user (the
-- customer id opens Dodo's billing portal: change card, cancel, invoices).
-- billing_state gains `card`: the user's subscription status, so the Plan tab
-- shows "Manage billing" instead of a second checkout.
-- ════════════════════════════════════════════════════════════════

alter table public.billing_accounts add column if not exists dodo_customer text;
alter table public.billing_accounts add column if not exists dodo_sub text;
alter table public.billing_accounts add column if not exists dodo_status text;
alter table public.billing_accounts add column if not exists dodo_cancel boolean not null default false;
create index if not exists billing_accounts_dodo_sub on public.billing_accounts (dodo_sub);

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
    ) end,
    'card', case when a.dodo_sub is null then null else jsonb_build_object(
      'status', a.dodo_status, 'cancel_at_end', a.dodo_cancel
    ) end
  );
end $$;

-- Record a Dodo subscription event for a user. Called by the webhook with the
-- subscription as Dodo reports it (fetched fresh from Dodo's API, not taken
-- from the webhook body alone).
--   p_until   next billing date + grace. Pro never moves backwards: a crypto
--             prepayment that runs longer is kept.
--   p_tx      'dodo:<payment_id>' on a successful charge (logged once in
--             billing_payments), null for status-only events.
create or replace function public.billing_dodo_sync(
  p_token text, p_user text, p_plan text, p_period text, p_until timestamptz,
  p_tx text, p_amount numeric, p_customer text, p_sub text, p_status text, p_cancel boolean
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare a billing_accounts; v_until timestamptz; v_active boolean := p_status = 'active'; v_new boolean := false;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  if p_user is null or length(p_user) > 64 then raise exception 'bad user'; end if;
  if p_plan not in ('founder', 'pro') then raise exception 'bad plan'; end if;
  if p_period not in ('month', 'year') then raise exception 'bad period'; end if;
  select * into a from billing_accounts where user_id = p_user for update;
  v_until := case when v_active and p_until is not null then greatest(coalesce(a.paid_until, now()), p_until) else a.paid_until end;
  if p_tx is not null and not exists (select 1 from billing_payments where tx = p_tx) then
    insert into billing_payments (user_id, source, tx, amount, plan, period, starts, ends, note)
    values (p_user, 'dodo', p_tx, p_amount, p_plan, p_period, now(), v_until, left('sub ' || coalesce(p_sub, ''), 300));
    v_new := true;
  end if;
  insert into billing_accounts (user_id, plan, paid_until, founder, dodo_customer, dodo_sub, dodo_status, dodo_cancel, updated_at)
  values (p_user, p_plan, v_until, v_active and p_plan = 'founder', p_customer, p_sub, p_status, coalesce(p_cancel, false), now())
  on conflict (user_id) do update set
    plan = case when v_active then excluded.plan else billing_accounts.plan end,
    paid_until = excluded.paid_until,
    founder = billing_accounts.founder or (v_active and excluded.founder),
    dodo_customer = coalesce(excluded.dodo_customer, billing_accounts.dodo_customer),
    dodo_sub = excluded.dodo_sub,
    dodo_status = excluded.dodo_status,
    dodo_cancel = excluded.dodo_cancel,
    updated_at = now();
  return private.billing_state(p_user) || jsonb_build_object('credited', v_new, 'user_id', p_user);
end $$;

-- The user's Dodo customer id (server only: opens the billing portal).
create or replace function public.billing_dodo_customer(p_token text, p_user text)
returns text
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  return (select dodo_customer from billing_accounts where user_id = p_user);
end $$;

revoke all on function public.billing_dodo_sync(text, text, text, text, timestamptz, text, numeric, text, text, text, boolean) from public;
revoke all on function public.billing_dodo_customer(text, text) from public;
grant execute on function public.billing_dodo_sync(text, text, text, text, timestamptz, text, numeric, text, text, text, boolean) to anon, service_role;
grant execute on function public.billing_dodo_customer(text, text) to anon, service_role;
