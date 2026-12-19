-- Local test database only. Never apply this file as a migration or on Supabase.
create schema auth;
create table auth.users(id uuid primary key, email text unique, email_confirmed_at timestamptz, deleted_at timestamptz);
create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id));
create role anon;
create role authenticated;
create role service_role bypassrls;
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select (auth.jwt()->>'sub')::uuid
$$;
grant usage on schema auth to authenticated, anon, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
