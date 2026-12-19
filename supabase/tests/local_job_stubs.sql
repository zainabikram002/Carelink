-- Disposable plain Postgres only. All dispatch stays inside the test transaction.
create schema vault;
create schema cron;
create schema net;
create table vault.decrypted_secrets(name text primary key, decrypted_secret text);
insert into vault.decrypted_secrets values ('carelink_project_url','https://demoonly.supabase.co'),
  ('carelink_reaper_service_jwt','local-fake-token');
create table cron.jobs(name text primary key, schedule text, command text);
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$
begin
  insert into cron.jobs values($1,$2,$3) on conflict(name) do update set schedule=$2,command=$3;
  return 1;
end $$;
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer)
returns bigint language plpgsql as $$
begin
  assert url='https://demoonly.supabase.co/functions/v1/a-session-reaper';
  assert headers->>'Authorization'='Bearer local-fake-token';
  assert body='{}'::jsonb;
  assert timeout_milliseconds=20000;
  return 42;
end $$;
