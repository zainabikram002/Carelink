-- A/B review correction. No policy seed or feature activation.
begin;
drop function public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb);

create table carelink_private.a_patient_registration_receipts (
  owner_id uuid primary key references public.profiles(id),
  request_id uuid not null,
  identity_hash_version text not null check(identity_hash_version='v1'),
  fingerprint bytea not null check(octet_length(fingerprint)=32),
  payload_digest bytea not null check(octet_length(payload_digest)=32),
  patient_id uuid not null unique references public.patients(id),
  carelink_id text not null
);
alter table carelink_private.a_patient_registration_receipts enable row level security;
revoke all on carelink_private.a_patient_registration_receipts from public,anon,authenticated,service_role;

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
  if exists(select from carelink_private.a_patient_registration_receipts a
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

create function public.b_complete_patient_registration(
  p_owner_id uuid,
  p_request_id uuid,
  p_identity_hash bytea,
  p_identity_hash_version text,
  p_request_fingerprint bytea,
  p_registration jsonb,
  p_consent_versions jsonb
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,auth,carelink_private
as $b_register_patient$
declare
  auth_user auth.users%rowtype;
  receipt carelink_private.a_patient_registration_receipts%rowtype;
  payload_digest bytea;
  patient_id uuid;
  carelink_id text;
  dob date;
  emergency_contact jsonb;
  consent_type text;
  random_bytes bytea;
begin
  if p_request_id is null or p_identity_hash_version is distinct from 'v1'
     or octet_length(p_request_fingerprint) is distinct from 32
     or p_owner_id is null or p_identity_hash is null or octet_length(p_identity_hash)<>32
     or jsonb_typeof(p_registration) is distinct from 'object'
     or jsonb_typeof(p_consent_versions) is distinct from 'object' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  if (p_registration - array['fullName','dateOfBirth','gender','identityType','phone','email','address','emergencyContact','consents'])<>'{}'::jsonb
     or (p_consent_versions - array['terms','privacy','emergency'])<>'{}'::jsonb
     or (select count(*) from jsonb_object_keys(p_consent_versions))<>3 then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;

  select * into auth_user from auth.users where id=p_owner_id for update;
  if not found or auth_user.deleted_at is not null
     or coalesce((to_jsonb(auth_user)->>'is_anonymous')::boolean,false)
     or (to_jsonb(auth_user)->>'banned_until')::timestamptz > clock_timestamp()
     or nullif(btrim(auth_user.email),'') is null or auth_user.email_confirmed_at is null
     or auth_user.phone is null or auth_user.phone_confirmed_at is null
     or jsonb_typeof(p_registration->'email') is distinct from 'string'
     or p_registration->>'email' is distinct from lower(btrim(auth_user.email))
     or p_registration->>'phone' is distinct from auth_user.phone then
    raise exception using errcode='42501',message='REGISTRATION_NOT_CONFIRMED';
  end if;
  if jsonb_typeof(p_registration->'fullName') is distinct from 'string'
     or length(btrim(p_registration->>'fullName')) not between 2 and 150
     or jsonb_typeof(p_registration->'dateOfBirth') is distinct from 'string'
     or jsonb_typeof(p_registration->'gender') is distinct from 'string'
     or p_registration->>'gender' not in ('female','male','other','prefer_not_to_say')
     or jsonb_typeof(p_registration->'identityType') is distinct from 'string'
     or p_registration->>'identityType' not in ('cnic','passport')
     or jsonb_typeof(p_registration->'phone') is distinct from 'string'
     or auth_user.phone !~ '^\+[1-9][0-9]{7,14}$'
     or jsonb_typeof(p_registration->'address') is distinct from 'string'
     or length(btrim(p_registration->>'address')) not between 4 and 500
     or jsonb_typeof(p_registration->'consents') is distinct from 'object'
     or ((p_registration->'consents') - array['terms','privacy','emergency'])<>'{}'::jsonb
     or (p_registration->'consents')<> '{"terms":true,"privacy":true,"emergency":true}'::jsonb then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  begin
    dob:=(p_registration->>'dateOfBirth')::date;
  exception when others then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end;
  if not isfinite(dob) or dob<'1900-01-01' or to_char(dob,'YYYY-MM-DD')<>p_registration->>'dateOfBirth' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;

  emergency_contact:=p_registration->'emergencyContact';
  if jsonb_typeof(emergency_contact) is distinct from 'object' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  if emergency_contact-array['name','relation','phone']<>'{}'::jsonb
     or (select count(*) from jsonb_object_keys(emergency_contact))<>3
     or jsonb_typeof(emergency_contact->'name') is distinct from 'string'
     or length(btrim(emergency_contact->>'name')) not between 2 and 160
     or jsonb_typeof(emergency_contact->'relation') is distinct from 'string'
     or nullif(btrim(emergency_contact->>'relation'),'') is null or length(emergency_contact->>'relation')>80
     or jsonb_typeof(emergency_contact->'phone') is distinct from 'string'
     or emergency_contact->>'phone' !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  -- Serialize policy publication with the consent snapshot through commit.
  perform 1 from carelink_private.a_enrollment_policy_versions
    where is_current order by policy_type for share;
  perform public.a_patient_enrollment_context(dob);
  perform carelink_private.a_require_enrollment_consent_versions(p_consent_versions);

  -- The Auth row lock serializes requests for this owner. Independently bind
  -- the trusted Edge MAC to the actual SQL inputs, even on a reused MAC.
  payload_digest:=sha256(convert_to(jsonb_build_array(p_identity_hash_version,
    encode(p_identity_hash,'hex'),p_registration,p_consent_versions)::text,'UTF8'));
  select * into receipt from carelink_private.a_patient_registration_receipts
    where owner_id=p_owner_id;
  if found then
    if receipt.request_id<>p_request_id then
      raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
    end if;
    if receipt.fingerprint<>p_request_fingerprint or receipt.payload_digest<>payload_digest then
      raise exception using errcode='22023',message='IDEMPOTENCY_CONFLICT';
    end if;
    if not exists(select from public.profiles pr join public.role_assignments r on r.user_id=pr.id
        where pr.id=p_owner_id and pr.account_status='active' and r.role='patient' and r.status='active') then
      raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
    end if;
    return jsonb_build_object('patientId',receipt.patient_id,'carelinkId',receipt.carelink_id);
  end if;

  begin
    insert into public.profiles(id,full_name,email,phone)
      values(p_owner_id,btrim(p_registration->>'fullName'),lower(btrim(auth_user.email)),auth_user.phone);
    random_bytes:=uuid_send(gen_random_uuid());
    select 'CL-'||string_agg(case when i=4 then '-' else '' end ||
      substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',1+get_byte(random_bytes,i)%32,1),'' order by i)
      into carelink_id from generate_series(0,7) i;
    insert into public.patients(user_id,carelink_id,identity_hash)
      values(p_owner_id,carelink_id,p_identity_hash) returning id into patient_id;
    insert into public.b_patient_details(patient_id,date_of_birth,gender,identity_type,address,emergency_contact)
      values(patient_id,dob,p_registration->>'gender',p_registration->>'identityType',
        btrim(p_registration->>'address'),emergency_contact);
    insert into public.b_health_profiles(patient_id,emergency_contact) values(patient_id,emergency_contact);
    foreach consent_type in array array['terms','privacy','emergency'] loop
      insert into public.consents(user_id,type,version)
        values(p_owner_id,consent_type,p_consent_versions->>consent_type);
    end loop;
    insert into public.role_assignments(user_id,role,status) values(p_owner_id,'patient','active');
    insert into carelink_private.a_patient_registration_receipts
      (owner_id,request_id,identity_hash_version,fingerprint,payload_digest,patient_id,carelink_id)
      values(p_owner_id,p_request_id,p_identity_hash_version,p_request_fingerprint,payload_digest,patient_id,carelink_id);
    perform public.log_audit('patient.registered','patient',patient_id,
      jsonb_build_object('consentTypes',jsonb_build_array('terms','privacy','emergency')),
      p_owner_id,'patient');
  exception when unique_violation then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end;
  return jsonb_build_object('patientId',patient_id,'carelinkId',carelink_id);
end;
$b_register_patient$;
revoke all on function public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb) to service_role;
commit;
