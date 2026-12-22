-- A owns preflight rate checks and policy locking. B 156000 owns the
-- only seven-argument registration transaction and its private retry rows.
begin;
revoke all on function public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)
  from public,anon,authenticated,service_role;

create or replace function carelink_private.a_require_enrollment_consent_versions(p_versions jsonb) returns void
language plpgsql volatile security definer set search_path=pg_catalog,carelink_private as $$
declare active jsonb;
begin
  if jsonb_typeof(p_versions) is distinct from 'object'
     or p_versions-array['terms','privacy','emergency']<>'{}'::jsonb
     or jsonb_typeof(p_versions->'terms') is distinct from 'string'
     or jsonb_typeof(p_versions->'privacy') is distinct from 'string'
     or jsonb_typeof(p_versions->'emergency') is distinct from 'string' then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  -- Lock the version snapshot through B's patient/role/consent commit.
  perform 1 from carelink_private.a_enrollment_policy_versions
    where is_current order by policy_type for share;
  active:=carelink_private.a_active_enrollment_policy_versions();
  if p_versions is distinct from active then
    raise exception using errcode='40001',message='CONSENT_POLICY_CHANGED';
  end if;
end $$;

-- An uncommitted key must not allow unlimited different identity attempts.
alter table carelink_private.a_patient_enrollment_attempts
  drop constraint a_patient_enrollment_attempts_pkey,
  add column attempt_id uuid primary key default gen_random_uuid();

create or replace function public.a_check_patient_enrollment_rate(owner_id uuid, request_id uuid) returns boolean
language plpgsql security definer set search_path=pg_catalog,public,carelink_private as $$
declare attempts integer;
begin
  if owner_id is null or request_id is null or not exists(
      select from auth.users u where u.id=owner_id and u.deleted_at is null
    ) then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended(owner_id::text,39150001));
  if exists(select from public.profiles p where p.id=$1 and p.account_status<>'active')
     or exists(select from public.patients p where p.user_id=$1 and not exists(
       select from public.role_assignments r where r.user_id=$1 and r.role='patient' and r.status='active'
     )) then raise exception 'REGISTRATION_UNAVAILABLE'; end if;
  if exists(select from public.patients p where p.user_id=$1)
     and exists(select from carelink_private.a_patient_enrollment_attempts a
      where a.owner_id=$1 and a.request_id=$2) then return true; end if;
  select count(*) into attempts from carelink_private.a_patient_enrollment_attempts a
    where a.owner_id=$1 and created_at>clock_timestamp()-interval '1 hour';
  if attempts>=5 then
    perform public.log_audit('auth.registration_limited','profile',$1,'{}',null,null);
    return false;
  end if;
  insert into carelink_private.a_patient_enrollment_attempts(owner_id,request_id)
    values($1,$2);
  delete from carelink_private.a_patient_enrollment_attempts a
    where a.owner_id=$1 and created_at<clock_timestamp()-interval '24 hours';
  return true;
end $$;

commit;
