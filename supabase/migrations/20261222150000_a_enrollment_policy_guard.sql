-- Authoritative adult enrollment policy versions and trusted request throttling.
-- B's registration transaction calls the private consent guard in its transaction.
begin;

create table carelink_private.a_enrollment_policy_versions (
  policy_type text not null check (policy_type in ('terms','privacy','emergency')),
  version text not null check (length(btrim(version)) between 1 and 64),
  content_sha256 bytea not null check (octet_length(content_sha256)=32),
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid not null references public.profiles(id),
  is_current boolean not null default true,
  primary key(policy_type,version)
);
create unique index a_one_current_enrollment_policy
  on carelink_private.a_enrollment_policy_versions(policy_type) where is_current;
alter table carelink_private.a_enrollment_policy_versions enable row level security;
revoke all on carelink_private.a_enrollment_policy_versions from public,anon,authenticated,service_role;

create function carelink_private.a_active_enrollment_policy_versions() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,carelink_private as $$
declare result jsonb;
begin
  select jsonb_object_agg(policy_type,version) into result
  from carelink_private.a_enrollment_policy_versions where is_current;
  if result is null or result ?& array['terms','privacy','emergency'] is not true
     or (select count(*) from jsonb_object_keys(result))<>3 then
    raise exception using errcode='55000',message='CONSENT_POLICY_UNAVAILABLE';
  end if;
  return result;
end $$;
revoke all on function carelink_private.a_active_enrollment_policy_versions()
  from public,anon,authenticated,service_role;

create function carelink_private.a_require_enrollment_consent_versions(p_versions jsonb) returns void
language plpgsql stable security definer set search_path=pg_catalog,carelink_private as $$
declare active jsonb;
begin
  if jsonb_typeof(p_versions) is distinct from 'object'
     or p_versions-array['terms','privacy','emergency']<>'{}'::jsonb
     or jsonb_typeof(p_versions->'terms') is distinct from 'string'
     or jsonb_typeof(p_versions->'privacy') is distinct from 'string'
     or jsonb_typeof(p_versions->'emergency') is distinct from 'string' then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  active:=carelink_private.a_active_enrollment_policy_versions();
  if p_versions is distinct from active then
    raise exception using errcode='40001',message='CONSENT_POLICY_CHANGED';
  end if;
end $$;
revoke all on function carelink_private.a_require_enrollment_consent_versions(jsonb)
  from public,anon,authenticated,service_role;

create function public.a_patient_enrollment_context(p_date_of_birth date) returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,carelink_private as $$
begin
  if p_date_of_birth is null or p_date_of_birth>(clock_timestamp() at time zone 'Asia/Karachi')::date
     or age((clock_timestamp() at time zone 'Asia/Karachi')::date,p_date_of_birth)<interval '18 years' then
    raise exception using errcode='22023',message='ADULT_ENROLLMENT_REQUIRED';
  end if;
  return jsonb_build_object('policyVersions',carelink_private.a_active_enrollment_policy_versions());
end $$;
revoke all on function public.a_patient_enrollment_context(date) from public,anon,authenticated;
grant execute on function public.a_patient_enrollment_context(date) to service_role;

create table carelink_private.a_patient_enrollment_attempts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(owner_id,request_id)
);
create index a_patient_enrollment_attempt_window
  on carelink_private.a_patient_enrollment_attempts(owner_id,created_at desc);
alter table carelink_private.a_patient_enrollment_attempts enable row level security;
revoke all on carelink_private.a_patient_enrollment_attempts from public,anon,authenticated,service_role;

create function public.a_check_patient_enrollment_rate(owner_id uuid, request_id uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,public,carelink_private as $$
declare attempts integer;
begin
  if owner_id is null or request_id is null or not exists(
      select from auth.users u where u.id=owner_id and u.deleted_at is null
    ) then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,39150001));
  if exists(select from carelink_private.a_patient_enrollment_attempts
      where owner_id=$1 and request_id=$2) then return true; end if;
  select count(*) into attempts from carelink_private.a_patient_enrollment_attempts
    where owner_id=$1 and created_at>clock_timestamp()-interval '1 hour';
  if attempts>=5 then
    perform public.log_audit('auth.registration_limited','profile',$1,'{}',null,null);
    raise exception using errcode='42501',message='RATE_LIMITED';
  end if;
  insert into carelink_private.a_patient_enrollment_attempts(owner_id,request_id)
    values($1,$2);
  delete from carelink_private.a_patient_enrollment_attempts
    where owner_id=$1 and created_at<clock_timestamp()-interval '24 hours';
  return true;
end $$;
revoke all on function public.a_check_patient_enrollment_rate(uuid,uuid)
  from public,anon,authenticated;
grant execute on function public.a_check_patient_enrollment_rate(uuid,uuid) to service_role;

comment on function public.a_patient_enrollment_context(date) is
  'Trusted A Edge call. Enforces adult age using Asia/Karachi date and returns authoritative consent versions only.';
comment on function carelink_private.a_require_enrollment_consent_versions(jsonb) is
  'B transaction guard. Compares the exact three consent versions under the same transaction as patient creation.';
commit;
