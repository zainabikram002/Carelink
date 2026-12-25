-- Local test database only. Never apply this file as a migration or on Supabase.
create schema auth;
create table auth.users(id uuid primary key, email text unique, email_confirmed_at timestamptz,
  phone text, phone_confirmed_at timestamptz, deleted_at timestamptz);
create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id), ip inet);
-- Deliberately absent from production migrations. Local seed preparation cannot
-- create an Auth identity unless this plain PostgreSQL test harness is present.
create schema carelink_test;
revoke all on schema carelink_test from public;
-- Disposable PostgreSQL metadata fixture only. Supabase provides this schema itself.
create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create function carelink_test.add_fictional_user(uid uuid, address text) returns void
language plpgsql as $$
begin
  if address is null or address not like '%@carelink.invalid' then raise exception 'Expected test address'; end if;
  insert into auth.users(id,email,email_confirmed_at) values(uid,address,now()) on conflict (id) do nothing;
  if not exists(select from auth.users where id=uid and email=address) then
    raise exception 'Test identity collision';
  end if;
end $$;
create role anon;
create role authenticated;
create role service_role bypassrls;
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt()->>'sub')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select auth.jwt()->>'role'
$$;
grant usage on schema auth to authenticated, anon, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
