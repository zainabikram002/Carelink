-- Additive Phase 3.9R-B correction. Keep the earlier migration immutable.
-- A's confirmed-Auth Edge is the only caller; current consent policy is
-- checked again inside this transaction by A's authoritative guard.
begin;

create table carelink_private.b_patient_enrollment_requests (
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  identity_hash bytea not null check (octet_length(identity_hash)=32),
  identity_hash_version text not null check (identity_hash_version='v1'),
  request_fingerprint bytea not null check (octet_length(request_fingerprint)=32),
  registration jsonb not null check (jsonb_typeof(registration)='object'),
  consent_versions jsonb not null check (jsonb_typeof(consent_versions)='object'),
  patient_id uuid not null references public.patients(id),
  created_at timestamptz not null default clock_timestamp(),
  primary key(owner_id,request_id)
);
alter table carelink_private.b_patient_enrollment_requests enable row level security;
revoke all on carelink_private.b_patient_enrollment_requests from public,anon,authenticated,service_role;

create or replace function public.b_complete_patient_registration(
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
as $b_register_patient_v2$
declare
  auth_user auth.users%rowtype;
  existing_request carelink_private.b_patient_enrollment_requests%rowtype;
  existing_patient public.patients%rowtype;
  patient_id uuid;
  carelink_id text;
  dob date;
  emergency_contact jsonb;
  consent_type text;
  consent_version text;
begin
  if p_owner_id is null or p_request_id is null or p_identity_hash is null
     or octet_length(p_identity_hash)<>32 or p_identity_hash_version is distinct from 'v1'
     or p_request_fingerprint is null or octet_length(p_request_fingerprint)<>32
     or jsonb_typeof(p_registration) is distinct from 'object'
     or jsonb_typeof(p_consent_versions) is distinct from 'object' then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  if (p_registration - array['fullName','dateOfBirth','gender','identityType','phone','email','address','emergencyContact'])<>'{}'::jsonb
     or (select count(*) from jsonb_object_keys(p_registration))<>8
     or (p_consent_versions - array['terms','privacy','emergency'])<>'{}'::jsonb
     or (select count(*) from jsonb_object_keys(p_consent_versions))<>3 then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;

  -- Serialize retries and role/profile initialization for this confirmed Auth identity.
  perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text,39156000));
  select * into auth_user from auth.users where id=p_owner_id for update;
  if not found or auth_user.deleted_at is not null or auth_user.email is null
     or auth_user.email_confirmed_at is null or auth_user.phone is null
     or auth_user.phone_confirmed_at is null
     or jsonb_typeof(p_registration->'fullName') is distinct from 'string'
     or nullif(btrim(p_registration->>'fullName'),'') is null or length(p_registration->>'fullName')>150
     or jsonb_typeof(p_registration->'dateOfBirth') is distinct from 'string'
     or jsonb_typeof(p_registration->'gender') is distinct from 'string'
     or nullif(btrim(p_registration->>'gender'),'') is null or length(p_registration->>'gender')>40
     or jsonb_typeof(p_registration->'identityType') is distinct from 'string'
     or p_registration->>'identityType' not in ('cnic','passport')
     or jsonb_typeof(p_registration->'phone') is distinct from 'string'
     or p_registration->>'phone' is distinct from auth_user.phone
     or auth_user.phone !~ '^\+[1-9][0-9]{7,14}$'
     or jsonb_typeof(p_registration->'email') is distinct from 'string'
     or lower(btrim(p_registration->>'email')) is distinct from lower(btrim(auth_user.email))
     or jsonb_typeof(p_registration->'address') is distinct from 'string'
     or nullif(btrim(p_registration->>'address'),'') is null or length(p_registration->>'address')>500 then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  begin
    dob:=(p_registration->>'dateOfBirth')::date;
  exception when others then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end;
  -- Reuse A's age/context boundary and consent version authority in this transaction.
  perform public.a_patient_enrollment_context(dob);
  perform carelink_private.a_require_enrollment_consent_versions(p_consent_versions);
  if dob<'1900-01-01' then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;

  emergency_contact:=p_registration->'emergencyContact';
  if jsonb_typeof(emergency_contact) is distinct from 'object'
     or (emergency_contact - array['name','relation','phone'])<>'{}'::jsonb
     or (select count(*) from jsonb_object_keys(emergency_contact))<>3
     or jsonb_typeof(emergency_contact->'name') is distinct from 'string'
     or nullif(btrim(emergency_contact->>'name'),'') is null or length(emergency_contact->>'name')>160
     or jsonb_typeof(emergency_contact->'relation') is distinct from 'string'
     or nullif(btrim(emergency_contact->>'relation'),'') is null or length(emergency_contact->>'relation')>80
     or jsonb_typeof(emergency_contact->'phone') is distinct from 'string'
     or emergency_contact->>'phone' !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using errcode='22023',message='VALIDATION_FAILED';
  end if;
  foreach consent_type in array array['terms','privacy','emergency'] loop
    consent_version:=p_consent_versions->>consent_type;
    if jsonb_typeof(p_consent_versions->consent_type) is distinct from 'string'
       or nullif(btrim(consent_version),'') is null or length(consent_version)>64 then
      raise exception using errcode='22023',message='VALIDATION_FAILED';
    end if;
  end loop;

  select * into existing_request from carelink_private.b_patient_enrollment_requests
    where owner_id=p_owner_id and request_id=p_request_id for update;
  if found then
    if existing_request.identity_hash is distinct from p_identity_hash
       or existing_request.identity_hash_version is distinct from p_identity_hash_version
       or existing_request.request_fingerprint is distinct from p_request_fingerprint
       or existing_request.registration is distinct from p_registration
       or existing_request.consent_versions is distinct from p_consent_versions then
      raise exception using errcode='22023',message='IDEMPOTENCY_CONFLICT';
    end if;
    select * into strict existing_patient from public.patients where id=existing_request.patient_id;
    return jsonb_build_object('patientId',existing_patient.id,'carelinkId',existing_patient.carelink_id);
  end if;

  -- One patient per confirmed owner and one owner per normalized identity digest.
  select * into existing_patient from public.patients where user_id=p_owner_id for update;
  if found then raise exception using errcode='22023',message='IDEMPOTENCY_CONFLICT'; end if;
  if exists(select from public.patients where identity_hash=p_identity_hash) then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;

  begin
    insert into public.profiles(id,full_name,email,phone)
      values(p_owner_id,btrim(p_registration->>'fullName'),lower(btrim(auth_user.email)),auth_user.phone);
    carelink_id:='CL-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    insert into public.patients(user_id,carelink_id,identity_hash)
      values(p_owner_id,carelink_id,p_identity_hash) returning id into patient_id;
    insert into public.b_patient_details(patient_id,date_of_birth,gender,identity_type,address,emergency_contact)
      values(patient_id,dob,btrim(p_registration->>'gender'),p_registration->>'identityType',
        btrim(p_registration->>'address'),emergency_contact);
    insert into public.b_health_profiles(patient_id,emergency_contact) values(patient_id,emergency_contact);
    foreach consent_type in array array['terms','privacy','emergency'] loop
      insert into public.consents(user_id,type,version)
        values(p_owner_id,consent_type,p_consent_versions->>consent_type);
    end loop;
    -- Patient role is created in the same transaction as profile and patient.
    insert into public.role_assignments(user_id,role,status)
      values(p_owner_id,'patient','active');
    insert into carelink_private.b_patient_enrollment_requests(
      owner_id,request_id,identity_hash,identity_hash_version,request_fingerprint,
      registration,consent_versions,patient_id)
      values(p_owner_id,p_request_id,p_identity_hash,p_identity_hash_version,p_request_fingerprint,
        p_registration,p_consent_versions,patient_id);
    perform public.log_audit('patient.registered','patient',patient_id,
      jsonb_build_object('consentTypes',jsonb_build_array('terms','privacy','emergency'),
        'requestId',p_request_id,'identityHashVersion',p_identity_hash_version),p_owner_id,'patient');
  exception when unique_violation then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end;
  return jsonb_build_object('patientId',patient_id,'carelinkId',carelink_id);
end;
$b_register_patient_v2$;

revoke all on function public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)
  to service_role;
-- Retire the obsolete, non-idempotent four-argument entry point.
revoke all on function public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)
  from public,anon,authenticated,service_role;

commit;
