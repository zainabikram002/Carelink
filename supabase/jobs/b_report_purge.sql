-- Optional install after project-owner review. Requires pg_cron, pg_net, Vault,
-- the deployed b-report-purge Edge Function, and its B_REPORT_PURGE_SECRET.
-- Never put service credentials or scheduler secrets in this file.
begin;
create or replace function carelink_private.dispatch_report_purge() returns bigint
language plpgsql security invoker set search_path=pg_catalog,pg_temp as $$
declare
  base_url text;
  service_jwt text;
  purge_secret text;
begin
  select decrypted_secret into base_url from vault.decrypted_secrets where name='carelink_project_url';
  select decrypted_secret into service_jwt from vault.decrypted_secrets where name='carelink_reaper_service_jwt';
  select decrypted_secret into purge_secret from vault.decrypted_secrets where name='carelink_b_report_purge_secret';
  if base_url is null or base_url !~ '^https://[a-z0-9]+[.]supabase[.]co$'
    or nullif(btrim(service_jwt),'') is null or nullif(btrim(purge_secret),'') is null then
    raise exception 'Missing or invalid report purge configuration';
  end if;
  return net.http_post(
    url := base_url||'/functions/v1/b-report-purge',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer '||service_jwt,
      'x-b-report-purge-secret',purge_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
end $$;
revoke all on function carelink_private.dispatch_report_purge() from public,anon,authenticated,service_role;

do $$
begin
  if not exists(select from vault.decrypted_secrets where name='carelink_project_url'
    and decrypted_secret ~ '^https://[a-z0-9]+[.]supabase[.]co$') or
    not exists(select from vault.decrypted_secrets where name='carelink_reaper_service_jwt'
    and nullif(btrim(decrypted_secret),'') is not null) or
    not exists(select from vault.decrypted_secrets where name='carelink_b_report_purge_secret'
    and nullif(btrim(decrypted_secret),'') is not null) then
    raise exception 'Configure the CareLink report purge Vault entries before scheduling';
  end if;
  perform cron.schedule('carelink-b-report-purge','*/5 * * * *',
    'select carelink_private.dispatch_report_purge()');
end $$;
commit;
