-- Close the functions only Mako's server calls to the public keys. The server uses the
-- secret key (service_role). They already check a token; this is a second lock.
-- bt_ingest (unused backtest import) had no token configured, so a null token passed.
-- Still open to anon on purpose: *_ingest and *_heartbeat, used by the GitHub recorders.
-- Undo: grant execute on function public.<name>(<args>) to anon;
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and (p.proname = 'bt_ingest' or p.proname ~ '^(billing|handle|prefs)_')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
