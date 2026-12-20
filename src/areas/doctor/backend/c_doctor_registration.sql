-- REVIEW DRAFT ONLY. Do not apply before 000_core.sql and trusted signup bridge.
-- Public registration is an A-authenticated server workflow. Never grant
-- anon/authenticated access to this write RPC or send password/file bytes here.
begin;
do $$
begin
  if to_regprocedure('public.c_prepare_doctor_registration(jsonb)') is null then
    raise exception 'Approved A/D doctor registration bridge required';
  end if;
end $$;

create table public.doctor_profiles (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null unique, -- add FK to canonical A doctors key after review
  qualification text not null check(length(btrim(qualification)) between 1 and 150),
  specialty text not null check(length(btrim(specialty)) between 1 and 100),
  years_experience integer not null check(years_experience between 0 and 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.doctor_profiles enable row level security;
revoke all on public.doctor_profiles from public,anon,authenticated;

create function public.register_doctor(payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  info jsonb; doc_id uuid; exp integer;
begin
  -- Only the server-side verified signup service can invoke this function.
  -- Auth creation and private file upload are coordinated by A outside this
  -- SQL transaction; A's bridge verifies that identity, profile photo and ownership
  -- and writes core profile, pending manual professional review and optional affiliation atomically.
  if payload is null or jsonb_typeof(payload)<>'object'
    or payload - array['enrollmentId','qualification','specialty','yearsExperience','verificationConsent','workplace','hospitalId','department'] <> '{}'::jsonb
    or coalesce(payload->>'enrollmentId','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or jsonb_typeof(payload->'yearsExperience') is distinct from 'number'
    or coalesce(payload->'verificationConsent','false'::jsonb)<>'true'::jsonb then raise exception 'VALIDATION_FAILED'; end if;
  if coalesce(length(btrim(payload->>'qualification')),0) not between 1 and 150
    or coalesce(length(btrim(payload->>'specialty')),0) not between 1 and 100
    or coalesce(payload->>'yearsExperience','') !~ '^[0-9]{1,3}$'
    or coalesce(payload->>'workplace','') not in ('hospital','independent')
    or (payload->>'workplace'='hospital' and (coalesce(payload->>'hospitalId','')='' or coalesce(length(btrim(payload->>'department')),0) not between 1 and 120))
    or (payload->>'workplace'='independent' and (coalesce(payload->>'hospitalId','')<>'' or coalesce(payload->>'department','')<>'')) then
    raise exception 'VALIDATION_FAILED';
  end if;
  exp := (payload->>'yearsExperience')::integer;
  if exp>80 then raise exception 'VALIDATION_FAILED'; end if;
  info := public.c_prepare_doctor_registration(payload);
  -- Bridge must consume a one-time, server-verified enrollment grant. Return
  -- only the trusted doctor UUID and actual pending states. It must not grant
  -- clinical privileges, even if the caller supplies an approved status field.
  if info is null or coalesce(info->>'licenceStatus','')<>'pending'
    or coalesce(info->>'affiliationStatus','')<>(case when payload->>'workplace'='hospital' then 'pending' else 'not_requested' end)
    or coalesce(info->>'doctorId','')='' then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  doc_id := (info->>'doctorId')::uuid;
  insert into public.doctor_profiles(doctor_id,qualification,specialty,years_experience)
  values(doc_id,btrim(payload->>'qualification'),btrim(payload->>'specialty'),exp);
  return jsonb_build_object('licenceStatus','pending','affiliationStatus',info->>'affiliationStatus');
exception when unique_violation then raise exception 'DUPLICATE_ACTIVE_REQUEST';
end $$;
revoke all on function public.register_doctor(jsonb) from public,anon,authenticated;
grant execute on function public.register_doctor(jsonb) to service_role;
commit;
