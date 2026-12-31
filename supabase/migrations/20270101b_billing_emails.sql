-- ════════════════════════════════════════════════════════════════
-- Billing emails: a log of what was sent, so nothing goes out twice
-- (webhook retries, two checks crediting the same payment, the daily
-- reminder job running twice).
--
--   kind  'hello' (Welcome to Mako) | 'welcome' (to Pro) | 'receipt' | 'remind5' | 'remind1' | 'expired'
--   ref   what the email is about: the payment tx for welcome/receipt, the
--         paid_until date for reminders (a renewal moves paid_until, so the
--         next period gets its own reminders), the user id for hello
--
-- Same pattern as the other billing tables: RLS on, no policies, every
-- function checks the MAKO_PREFS_TOKEN secret.
-- ════════════════════════════════════════════════════════════════

create table if not exists public.billing_emails (
  id bigserial primary key,
  user_id text not null,
  kind text not null check (kind in ('hello', 'welcome', 'receipt', 'remind5', 'remind1', 'expired')),
  ref text not null,
  sent_at timestamptz not null default now(),
  unique (kind, ref)
);
alter table public.billing_emails enable row level security;
create index if not exists billing_emails_user on public.billing_emails (user_id, sent_at desc);

-- Everyone already using Mako counts as greeted, so they don't get a late welcome.
insert into public.billing_emails (user_id, kind, ref)
select user_id, 'hello', user_id from public.user_prefs
union
select user_id, 'hello', user_id from public.billing_accounts
on conflict (kind, ref) do nothing;

-- Reserve an email before sending it. true = go ahead, false = already sent.
create or replace function public.billing_email_claim(p_token text, p_user text, p_kind text, p_ref text)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
declare n int;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  insert into billing_emails (user_id, kind, ref) values (p_user, p_kind, left(p_ref, 200))
  on conflict (kind, ref) do nothing;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Undo a claim when the send itself failed, so the next try can send it.
create or replace function public.billing_email_release(p_token text, p_kind text, p_ref text)
returns void
language plpgsql
security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  delete from billing_emails where kind = p_kind and ref = left(p_ref, 200);
end $$;

-- Details for a credited payment, and whether it's the user's first paid one
-- (first → "Welcome to Pro", later → plain receipt). Manual grants don't count.
create or replace function public.billing_payment_info(p_token text, p_tx text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
declare p billing_payments; n int;
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  select * into p from billing_payments where tx = p_tx;
  if p.id is null then return null; end if;
  select count(*) into n from billing_payments where user_id = p.user_id and source <> 'manual' and id <= p.id;
  return to_jsonb(p) || jsonb_build_object('nth_paid', n);
end $$;

-- Accounts the daily reminder job should look at: Pro ending within ~6 days,
-- or ended in the last 3 days. Card subscriptions that renew are left out.
--   last_source  how they last paid ('np' | 'hl' | 'arb' | 'dodo'), null = never
--                paid (Pro added by hand)
create or replace function public.billing_reminder_candidates(p_token text)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'private'
as $$
begin
  if not private.prefs_token_ok(p_token) then raise exception 'unauthorized'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'plan', a.plan, 'paid_until', a.paid_until, 'founder', a.founder,
      'last_source', (select p.source from billing_payments p where p.user_id = a.user_id and p.source <> 'manual' order by p.id desc limit 1),
      'card_status', a.dodo_status))
    from billing_accounts a
    where a.plan <> 'free' and a.paid_until is not null
      and a.paid_until > now() - interval '3 days'
      and a.paid_until < now() + interval '6 days'
      and not (coalesce(a.dodo_status, '') = 'active' and not a.dodo_cancel)
  ), '[]'::jsonb);
end $$;

-- Server only (the secret key), like the other billing functions since 1 Jan 2027.
revoke all on table public.billing_emails from public, anon, authenticated;
revoke all on sequence public.billing_emails_id_seq from public, anon, authenticated;
revoke all on function public.billing_email_claim(text, text, text, text) from public, anon, authenticated;
grant execute on function public.billing_email_claim(text, text, text, text) to service_role;
revoke all on function public.billing_email_release(text, text, text) from public, anon, authenticated;
grant execute on function public.billing_email_release(text, text, text) to service_role;
revoke all on function public.billing_payment_info(text, text) from public, anon, authenticated;
grant execute on function public.billing_payment_info(text, text) to service_role;
revoke all on function public.billing_reminder_candidates(text) from public, anon, authenticated;
grant execute on function public.billing_reminder_candidates(text) to service_role;
