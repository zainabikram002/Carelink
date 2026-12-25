-- Optional install after project owner review. Requires pg_cron, pg_net, Vault
-- and the deployed a-session-reaper function. Never paste credentials into this file.
begin;
create or replace function carelink_private.dispatch_session_reaper() returns bigint
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  base_url text;
  bearer text;
begin
  select decrypted_secret into base_url from vault.decrypted_secrets where name='carelink_project_url';
  select decrypted_secret into bearer from vault.decrypted_secrets where name='carelink_reaper_service_jwt';
  if base_url is null or base_url !~ '^https://[a-z0-9]+[.]supabase[.]co$'
    or nullif(btrim(bearer),'') is null then raise exception 'Missing or invalid reaper configuration'; end if;
  return net.http_post(
    url := base_url||'/functions/v1/a-session-reaper',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end $$;
revoke all on function carelink_private.dispatch_session_reaper() from public,anon,authenticated,service_role;

do $$
begin
  if not exists(select from vault.decrypted_secrets where name='carelink_project_url'
    and decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co$') or
    not exists(select from vault.decrypted_secrets where name='carelink_reaper_service_jwt'
    and nullif(btrim(decrypted_secret),'') is not null) then
    raise exception 'Configure the CareLink reaper Vault entries before scheduling';
  end if;
  perform cron.schedule('carelink-a-session-reaper','*/5 * * * *',
    'select carelink_private.dispatch_session_reaper()');
end $$;
commit;
