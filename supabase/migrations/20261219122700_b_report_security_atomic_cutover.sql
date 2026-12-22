begin;
-- 20261219122700_b_doctor_report_files.sql
-- B-owned clinician file authorization. Apply after B's 122000 clinical
-- bridges and A's 122500 chart invalidation migration, after contract approval.


do $b_require_clinical_context$
begin
  if to_regprocedure('public.c_clinical_context(uuid,text)') is null
     or to_regprocedure('public.c_clinical_report_target(uuid)') is null
     or to_regprocedure('carelink_private.b_doctor_clinical_context(uuid,uuid,uuid,text)') is null then
    raise exception 'Approved A/C clinical authorization bridges are required';
  end if;
end;
$b_require_clinical_context$;

-- Return only attachment metadata for an active, shared, accepted report and
-- a currently authorized appointment. Client-supplied scope is compared with
-- A's server-derived scope; it never grants access by itself.
create function public.b_list_authorized_report_attachments(
  p_patient_id uuid,p_session_id uuid,p_workplace_id uuid,p_record_id uuid
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_files$
declare r public.b_medical_records%rowtype; a jsonb; target jsonb; deadline timestamptz;
begin
  select * into r from public.b_medical_records where id=p_record_id;
  if not found or r.patient_id<>p_patient_id or r.status<>'active' or r.visibility<>'shared'
     or r.record_type not in ('lab','imaging') then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  a:=public.c_clinical_context(p_patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(p_patient_id,p_session_id,p_workplace_id,'report_read');
  if a->>'sessionId' is distinct from p_session_id::text
     or a->>'workplaceId' is distinct from p_workplace_id::text then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  target:=public.c_clinical_report_target(p_record_id);
  if target->>'eligible' is distinct from 'true' or target->>'patientId' is distinct from p_patient_id::text then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  begin deadline:=(a->>'expiresAt')::timestamptz;
  exception when others then raise exception using errcode='42501',message='NO_ACTIVE_SESSION'; end;
  if deadline is null or not isfinite(deadline) or deadline<=statement_timestamp() then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  return jsonb_build_object(
    'patientId',p_patient_id,'sessionId',p_session_id,'workplaceId',p_workplace_id,
    'recordId',p_record_id,'expiresAt',deadline,
    'files',coalesce((select jsonb_agg(jsonb_build_object(
      'id',f.id,'name','report-'||f.id::text||case f.file_mime
        when 'application/pdf' then '.pdf' when 'image/jpeg' then '.jpg' else '.png' end,
      'mime',f.file_mime,'size',f.file_bytes) order by f.id)
      from public.b_record_attachments f
      where f.record_id=p_record_id and f.storage_bucket='medical-files'), '[]'::jsonb)
  );
end;
$b_files$;
revoke all on function public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid) to authenticated;

-- Extend the existing patient-owned signer lookup to an appointment doctor.
-- Edge Function b-report-download continues to require a verified JWT and
-- creates a short-lived signed URL only after this function succeeds.
create or replace function public.b_get_my_attachment_location(p_attachment_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_location$
declare location jsonb; target jsonb; record_id uuid; patient_id uuid; ctx jsonb;
begin
  if exists(select from carelink_private.active_login() l where l.role='patient') then
    select jsonb_build_object('path',a.object_path,'bucket',a.storage_bucket,'audience','patient') into location
    from public.b_record_attachments a
    where a.id=p_attachment_id and (
      exists(select from public.b_medical_records r where r.id=a.record_id
        and r.patient_id=public.b_my_patient_id() and r.status='active'
        and a.storage_bucket in ('medical-files','b-private-reports'))
      or exists(select from public.b_report_submissions s where s.id=a.submission_id
        and s.patient_id=public.b_my_patient_id() and s.status='pending_patient' and s.expires_at>now()
        and s.storage_state='quarantined' and s.purge_completed_at is null)
    );
  end if;
  if location is not null then return location; end if;

  select r.id,r.patient_id into record_id,patient_id
  from public.b_record_attachments f
  join public.b_medical_records r on r.id=f.record_id
  where f.id=p_attachment_id and f.storage_bucket='medical-files'
    and r.status='active' and r.visibility='shared' and r.record_type in ('lab','imaging');
  if record_id is null then return null; end if;
  target:=public.c_clinical_report_target(record_id);
  if target->>'eligible' is distinct from 'true' then return null; end if;
  ctx:=public.c_clinical_context(patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(patient_id,
    (ctx->>'sessionId')::uuid,(ctx->>'workplaceId')::uuid,'report_read');
  if ctx->>'expiresAt' is null or (ctx->>'expiresAt')::timestamptz<=statement_timestamp() then return null; end if;

  select jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','doctor',
    'expiresAt',ctx->>'expiresAt') into location
  from public.b_record_attachments f where f.id=p_attachment_id and f.storage_bucket='medical-files';
  return location;
end;
$b_location$;
revoke all on function public.b_get_my_attachment_location(uuid) from public,anon;
grant execute on function public.b_get_my_attachment_location(uuid) to authenticated;

-- The Edge Function calls this only after Storage has created a signed URL.
-- Re-resolve the attachment under the caller JWT so the audit row and URL
-- issuance cannot rely on stale client-supplied role or patient identifiers.
create function public.b_log_my_attachment_url_issued(p_attachment_id uuid)
returns void language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $b_file_audit$
declare location jsonb; patient_id uuid; ctx jsonb; actor_role text;
begin
  location:=public.b_get_my_attachment_location(p_attachment_id);
  if location is null then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select l.role into actor_role from carelink_private.active_login() l;
  if actor_role='doctor' then
    select r.patient_id into patient_id
    from public.b_record_attachments f join public.b_medical_records r on r.id=f.record_id
    where f.id=p_attachment_id and f.storage_bucket='medical-files';
    if patient_id is null then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
    ctx:=public.c_clinical_context(patient_id,'report_read');
    perform carelink_private.b_doctor_clinical_context(patient_id,
      (ctx->>'sessionId')::uuid,(ctx->>'workplaceId')::uuid,'report_read');
    perform public.log_audit('file.url_issued','record_attachment',p_attachment_id,
      jsonb_build_object('sessionId',ctx->'sessionId','workplaceId',ctx->'workplaceId'));
  elsif actor_role='patient' then
    perform public.log_audit('file.url_issued','record_attachment',p_attachment_id,'{}'::jsonb);
  else
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
end;
$b_file_audit$;
revoke all on function public.b_log_my_attachment_url_issued(uuid) from public,anon;
grant execute on function public.b_log_my_attachment_url_issued(uuid) to authenticated;


-- 20261219123000_c_doctor_registration.sql
-- REVIEW DRAFT ONLY. Do not apply before 000_core.sql and trusted signup bridge.
-- Public registration is an A-authenticated server workflow. Never grant
-- anon/authenticated access to this write RPC or send password/file bytes here.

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

-- 20261219124000_c_appointments.sql
-- PROPOSED C migration. Not in supabase/migrations yet.
-- Apply ONLY after shared core and bridge functions have been reviewed.
-- See INTEGRATION.md. Missing integrations abort the whole transaction.

do $$
begin
  if to_regprocedure('public.c_booking_context()') is null
     or to_regprocedure('public.c_bookable_providers()') is null
     or to_regprocedure('public.c_booking_event(text,jsonb)') is null then
    raise exception 'Module C: approved identity, privilege and event bridges required';
  end if;
end $$;
create extension if not exists btree_gist;

create table public.appointment_slots (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null, location_id uuid not null,
  starts_at timestamptz not null, ends_at timestamptz not null,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique(id, doctor_id, location_id),
  exclude using gist (doctor_id with =, tstzrange(starts_at, ends_at, '[)') with &&)
    where (removed_at is null)
);
create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  slot_id uuid not null, patient_id uuid not null,
  doctor_id uuid not null, location_id uuid not null,
  visit_type text not null check (length(btrim(visit_type)) between 1 and 100),
  purpose text not null check (length(btrim(purpose)) between 1 and 1000),
  status text not null default 'booked' check (status in ('booked','cancelled','completed','no_show')),
  cancellation_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (slot_id, doctor_id, location_id) references public.appointment_slots(id, doctor_id, location_id),
  check ((status = 'cancelled') = (cancellation_reason is not null))
);
create unique index c_one_booking_per_slot on public.appointments(slot_id) where status <> 'cancelled';
create index c_patient_doctor on public.appointments(patient_id,doctor_id,status);
create index c_doctor_location on public.appointments(doctor_id,location_id,status);
alter table public.appointments enable row level security;
alter table public.appointment_slots enable row level security;
revoke all on public.appointments, public.appointment_slots from public, anon, authenticated;

-- Active context must come from A, never from a frontend actor parameter.
create function public.c_actor() returns jsonb language plpgsql stable
security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_booking_context();
begin
  if a is null or coalesce(a->>'role','') not in ('patient','doctor','hospital_admin')
    or not coalesce((a->>'active')::boolean,false)
    or (case a->>'role'
       when 'patient' then a->>'patientId' is null
       when 'doctor' then a->>'doctorId' is null or a->>'locationId' is null
       when 'hospital_admin' then a->>'hospitalId' is null
       else true end) then
    raise exception 'FORBIDDEN';
  end if;
  return a;
end $$;

create function public.c_provider(d uuid, l uuid) returns jsonb language sql stable
security definer set search_path = pg_catalog, pg_temp as $$
  select p from jsonb_array_elements(public.c_bookable_providers()) p
  where p->>'doctorId'=d::text and p#>>'{location,id}'=l::text
    and p->>'approved'='true' and p->>'active'='true' limit 1
$$;

create function public.c_scope(a jsonb, p uuid, d uuid, l uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
 select coalesce(case a->>'role'
    when 'patient' then a->>'patientId'=p::text
    when 'doctor' then a->>'doctorId'=d::text and a->>'locationId'=l::text and public.c_provider(d,l) is not null
    when 'hospital_admin' then a->>'hospitalId'=l::text and public.c_provider(d,l)#>>'{location,kind}'='hospital'
    else false end,false)
$$;

-- Trusted appointment-window read for A's session engine. Returns no records
-- and grants no access. A supplies its server-derived patient/doctor/workplace
-- and time, checks privileges, and coordinates locks with terminal transitions.
create function public.c_appointment_access_window(appointment_id uuid, patient_id uuid, doctor_id uuid, location_id uuid, as_of timestamptz)
returns jsonb language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('opensAt',s.starts_at-interval '24 hours','closesAt',s.starts_at+interval '24 hours')
  from public.appointments a join public.appointment_slots s on s.id=a.slot_id
  where a.id=$1 and a.patient_id=$2 and a.doctor_id=$3 and a.location_id=$4 and a.status='booked'
    and $5>=s.starts_at-interval '24 hours' and $5<s.starts_at+interval '24 hours'
$$;
revoke all on function public.c_appointment_access_window(uuid,uuid,uuid,uuid,timestamptz) from public,anon,authenticated;

create function public.c_slot_json(s public.appointment_slots) returns jsonb
language sql immutable set search_path = pg_catalog, pg_temp as $$
 select jsonb_build_object('id',s.id,'doctorId',s.doctor_id,'locationId',s.location_id,
   'startsAt',s.starts_at,'endsAt',s.ends_at)
$$;
create function public.c_appointment_json(r public.appointments, a jsonb) returns jsonb
language sql immutable set search_path = pg_catalog, pg_temp as $$
 select jsonb_build_object('id',r.id,'slotId',r.slot_id,'doctorId',r.doctor_id,
   'locationId',r.location_id,'status',r.status,
   'patientId',case when a->>'role'='hospital_admin' then 'Masked' else r.patient_id::text end,
   'visitType',case when a->>'role'='hospital_admin' then '' else r.visit_type end,
   'purpose',case when a->>'role'='hospital_admin' then '' else r.purpose end)
 || case when a->>'role'<>'hospital_admin' and r.cancellation_reason is not null
    then jsonb_build_object('cancellationReason',r.cancellation_reason) else '{}'::jsonb end
$$;

create function public.search_providers(filters jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); result jsonb;
begin
  if a->>'role'<>'patient' then raise exception 'FORBIDDEN'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'doctorId',p->>'doctorId','name',p->>'name','specialty',p->>'specialty',
    'location', jsonb_build_object('id',p#>>'{location,id}','kind',p#>>'{location,kind}','name',p#>>'{location,name}'),
    'approved',true,'active',true) order by p->>'name'), '[]'::jsonb) into result
  from jsonb_array_elements(public.c_bookable_providers()) p
  where p->>'approved'='true' and p->>'active'='true'
    and (coalesce(filters->>'specialty','')='' or p->>'specialty'=filters->>'specialty')
    and (coalesce(filters->>'locationId','')='' or p#>>'{location,id}'=filters->>'locationId')
    and strpos(lower(concat_ws(' ',p->>'name',p->>'specialty',p#>>'{location,name}')),lower(btrim(coalesce(filters->>'query',''))))>0;
  perform public.c_booking_event('provider.search','{}'::jsonb);
  return result;
end $$;

-- Read RPCs proposed because the PRD doesn't specify their signatures.
create function public.list_appointment_slots(doctor_id uuid, location_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); result jsonb;
begin
  if a->>'role'<>'patient' and not public.c_scope(a,null,$1,$2) then raise exception 'FORBIDDEN'; end if;
  if public.c_provider($1,$2) is null then raise exception 'NOT_VERIFIED'; end if;
  select coalesce(jsonb_agg(public.c_slot_json(s) order by s.starts_at),'[]'::jsonb) into result
  from public.appointment_slots s where s.doctor_id=$1 and s.location_id=$2
    and s.removed_at is null and s.starts_at>clock_timestamp()
    and (a->>'role'<>'patient' or not exists(select 1 from public.appointments r where r.slot_id=s.id and r.status<>'cancelled'));
  perform public.c_booking_event('appointment.slots_read','{}'::jsonb);
  return result;
end $$;

create function public.list_appointments() returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); result jsonb;
begin
  select coalesce(jsonb_agg(public.c_appointment_json(r,a) || jsonb_build_object('startsAt',s.starts_at,'endsAt',s.ends_at) order by s.starts_at),'[]'::jsonb)
  into result from public.appointments r join public.appointment_slots s on s.id=r.slot_id
  where public.c_scope(a,r.patient_id,r.doctor_id,r.location_id);
  perform public.c_booking_event('appointment.list_read','{}'::jsonb);
  return result;
end $$;

create function public.book_appointment(slot_id uuid, patient_id uuid, visit_type text, purpose text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); s public.appointment_slots; r public.appointments;
begin
  if not coalesce(a->>'role'='patient' and a->>'patientId'=$2::text,false) then raise exception 'FORBIDDEN'; end if;
  if $3 is null or $4 is null or length(btrim($3)) not between 1 and 100 or length(btrim($4)) not between 1 and 1000 then raise exception 'VALIDATION_FAILED'; end if;
  select * into s from public.appointment_slots t where t.id=$1 and t.removed_at is null for update;
  if not found then raise exception 'SLOT_TAKEN'; end if;
  if s.starts_at<=clock_timestamp() then raise exception 'VALIDATION_FAILED'; end if;
  if public.c_provider(s.doctor_id,s.location_id) is null then raise exception 'NOT_VERIFIED'; end if;
  -- Different slots must also serialize for the same patient and doctor.
  perform pg_advisory_xact_lock(hashtextextended($2::text||':'||s.doctor_id::text,0));
  if s.starts_at<=clock_timestamp() then raise exception 'VALIDATION_FAILED'; end if;
  if public.c_provider(s.doctor_id,s.location_id) is null then raise exception 'NOT_VERIFIED'; end if;
  if exists(select 1 from public.appointments t where t.slot_id=s.id and t.status<>'cancelled') then raise exception 'SLOT_TAKEN'; end if;
  if (select count(*) from public.appointments t join public.appointment_slots x on x.id=t.slot_id
      where t.patient_id=$2 and t.doctor_id=s.doctor_id and t.status='booked' and x.starts_at>clock_timestamp())>=3 then
    raise exception 'VALIDATION_FAILED';
  end if;
  begin
    insert into public.appointments(slot_id,patient_id,doctor_id,location_id,visit_type,purpose)
    values(s.id,$2,s.doctor_id,s.location_id,btrim($3),btrim($4)) returning * into r;
  exception when unique_violation then raise exception 'SLOT_TAKEN'; end;
  perform public.c_booking_event('appointment.booked',jsonb_build_object('appointmentId',r.id,'patientId',r.patient_id,'doctorId',r.doctor_id,'locationId',r.location_id,'actorRole',a->>'role'));
  return public.c_appointment_json(r,a);
end $$;

create function public.cancel_appointment(id uuid, reason text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); r public.appointments; s public.appointment_slots;
begin
  select * into r from public.appointments t where t.id=$1;
  if not found or not public.c_scope(a,r.patient_id,r.doctor_id,r.location_id) then raise exception 'FORBIDDEN'; end if;
  -- Consistent lock order (slot before appointment).
  select * into s from public.appointment_slots t where t.id=r.slot_id for update;
  select * into r from public.appointments t where t.id=$1 for update;
  if r.status<>'booked' then raise exception 'INVALID_TRANSITION'; end if;
  if $2 is null or length(btrim($2)) not between 1 and 1000 then raise exception 'VALIDATION_FAILED'; end if;
  if a->>'role'='patient' and s.starts_at-clock_timestamp()<interval '2 hours' then raise exception 'VALIDATION_FAILED'; end if;
  update public.appointments t set status='cancelled',cancellation_reason=btrim($2),updated_at=clock_timestamp() where t.id=$1 returning * into r;
  -- A's bridge MUST close the linked session and notify within this transaction;
  -- failure rolls back the cancellation, including release of the slot.
  perform public.c_booking_event('appointment.cancelled',jsonb_build_object('appointmentId',r.id,'patientId',r.patient_id,'doctorId',r.doctor_id,'locationId',r.location_id,'actorRole',a->>'role'));
  return public.c_appointment_json(r,a);
end $$;

create function public.set_appointment_outcome(id uuid, outcome text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); r public.appointments;
begin
  if a->>'role'<>'doctor' then raise exception 'FORBIDDEN'; end if;
  select * into r from public.appointments t where t.id=$1 for update;
  if not found or not public.c_scope(a,r.patient_id,r.doctor_id,r.location_id) then raise exception 'FORBIDDEN'; end if;
  if r.status<>'booked' then raise exception 'INVALID_TRANSITION'; end if;
  if $2 is null or $2 not in ('completed','no_show') then raise exception 'VALIDATION_FAILED'; end if;
  update public.appointments t set status=$2,updated_at=clock_timestamp() where t.id=$1 returning * into r;
  perform public.c_booking_event('appointment.'||$2,jsonb_build_object('appointmentId',r.id,'patientId',r.patient_id,'doctorId',r.doctor_id,'locationId',r.location_id,'actorRole',a->>'role'));
  return public.c_appointment_json(r,a);
end $$;

create function public.c_write_slot(a jsonb, op text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  k uuid := coalesce((payload->>'id')::uuid,gen_random_uuid());
  d uuid := (payload->>'doctorId')::uuid; l uuid := (payload->>'locationId')::uuid;
  st timestamptz; en timestamptz;
  p jsonb; s public.appointment_slots; had boolean;
begin
  p := public.c_provider(d,l);
  if not public.c_scope(a,null,d,l) or not coalesce(
    (a->>'role'='doctor' and p#>>'{location,kind}'='clinic') or
    (a->>'role'='hospital_admin' and p#>>'{location,kind}'='hospital'),false) then raise exception 'FORBIDDEN'; end if;
  -- New slots have no row to lock. Serialize all locations for this doctor
  -- before any slot row lock so concurrent GiST checks cannot wait on each other.
  perform pg_advisory_xact_lock(hashtextextended('carelink:slots:' || d::text, 0));
  -- Approval or the active workplace may have changed while waiting.
  if public.c_actor() is distinct from a or not public.c_scope(a,null,d,l)
     or public.c_provider(d,l) is distinct from p then raise exception 'FORBIDDEN'; end if;
  select * into s from public.appointment_slots t where t.id=k for update;
  had := found;
  if had and (s.doctor_id<>d or s.location_id<>l or s.removed_at is not null) then raise exception 'FORBIDDEN'; end if;
  if op='create' and had then raise exception 'VALIDATION_FAILED'; end if;
  if op in ('edit','delete') and not had then raise exception 'FORBIDDEN'; end if;
  if had and exists(select 1 from public.appointments r where r.slot_id=k and r.status<>'cancelled') then raise exception 'INVALID_TRANSITION'; end if;
  if op='delete' then
    update public.appointment_slots t set removed_at=clock_timestamp(),updated_at=clock_timestamp() where t.id=k returning * into s;
  else
    st := (payload->>'startsAt')::timestamptz; en := (payload->>'endsAt')::timestamptz;
    if st is null or en is null or st<=clock_timestamp() or en<=st then raise exception 'VALIDATION_FAILED'; end if;
    -- Preserve original slot time for historical cancelled bookings.
    if had and exists(select 1 from public.appointments r where r.slot_id=k) then raise exception 'INVALID_TRANSITION'; end if;
    begin
      if had then
        update public.appointment_slots t set starts_at=st,ends_at=en,updated_at=clock_timestamp() where t.id=k returning * into s;
      else
        insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at) values(k,d,l,st,en) returning * into s;
      end if;
    exception when exclusion_violation or unique_violation then raise exception 'VALIDATION_FAILED'; end;
  end if;
  perform public.c_booking_event('appointment.slot_'||op,jsonb_build_object('slotId',s.id,'doctorId',d,'locationId',l));
  return public.c_slot_json(s);
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then raise exception 'VALIDATION_FAILED';
end $$;

create function public.upsert_availability(payload jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); op text := coalesce(payload->>'op','upsert');
begin
  if a->>'role'<>'doctor' then raise exception 'FORBIDDEN'; end if;
  if op not in ('upsert','delete') then raise exception 'VALIDATION_FAILED'; end if;
  return public.c_write_slot(a,op,payload);
end $$;
create function public.manage_hospital_slots(op text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor();
begin
  if a->>'role'<>'hospital_admin' then raise exception 'FORBIDDEN'; end if;
  if $1 is null or $1 not in ('create','edit','delete') then raise exception 'VALIDATION_FAILED'; end if;
  return public.c_write_slot(a,$1,$2);
end $$;

-- All internal helpers are inaccessible to app users (including synthetic actor input).
revoke all on function public.c_actor(),public.c_provider(uuid,uuid),public.c_scope(jsonb,uuid,uuid,uuid),
 public.c_slot_json(public.appointment_slots),public.c_appointment_json(public.appointments,jsonb),public.c_write_slot(jsonb,text,jsonb)
 from public,anon,authenticated;
revoke all on function public.search_providers(jsonb),public.list_appointment_slots(uuid,uuid),public.list_appointments(),
 public.book_appointment(uuid,uuid,text,text),public.cancel_appointment(uuid,text),public.set_appointment_outcome(uuid,text),
 public.upsert_availability(jsonb),public.manage_hospital_slots(text,jsonb) from public,anon,authenticated;
grant execute on function public.search_providers(jsonb),public.list_appointment_slots(uuid,uuid),public.list_appointments(),
 public.book_appointment(uuid,uuid,text,text),public.cancel_appointment(uuid,text),public.set_appointment_outcome(uuid,text),
 public.upsert_availability(jsonb),public.manage_hospital_slots(text,jsonb) to authenticated;

-- 20261219125000_c_clinical.sql
-- C clinical migration draft. Do not apply before A/B contracts and review.
-- Fictional prescription demonstration only, NOT a clinical checker.

do $$
begin
  if to_regprocedure('public.c_clinical_context(uuid,text)') is null
    or to_regprocedure('public.c_demo_allergy_tags(uuid)') is null
    or to_regprocedure('public.c_clinical_write_record(uuid,text,jsonb,jsonb)') is null
    or to_regprocedure('public.c_clinical_visible_record(uuid)') is null
    or to_regprocedure('public.c_clinical_stop_record(uuid,text)') is null
    or to_regprocedure('public.c_clinical_report_target(uuid)') is null
    or to_regprocedure('public.c_clinical_mark_reviewed(uuid,uuid)') is null
    or to_regprocedure('public.c_clinical_event(text,jsonb)') is null then
    raise exception 'Approved A/B clinical bridges required';
  end if;
end $$;
create table public.formulary (
  id uuid primary key default gen_random_uuid(),
  drug_key text not null unique, label text not null, demo_class text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- Minimal sample fixture. No real dose recommendations or clinically validated data.
insert into public.formulary(drug_key,label,demo_class) values
 ('amoxicillin','Amoxicillin (demo)','demo-penicillin-class'),
 ('ampicillin','Ampicillin (demo)','demo-penicillin-class'),
 ('co-amoxiclav','Co-amoxiclav (demo)','demo-penicillin-class'),
 ('sample-other','Sample medication (fictional)','demo-other-class');
create table public.prescriptions (
 id uuid primary key default gen_random_uuid(),
 patient_id uuid not null, prescriber_user_id uuid not null, workplace_id uuid not null,
 record_id uuid not null unique, drug_id uuid not null references public.formulary(id),
 details jsonb not null, status text not null default 'active' check(status in ('active','stopped')),
 override_reason text, stop_reason text, stopped_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check ((status='stopped')=(stop_reason is not null and stopped_at is not null))
);
create index c_rx_patient_status on public.prescriptions(patient_id,status);
create table public.report_reviews (
 id uuid primary key default gen_random_uuid(), source_record_id uuid not null,
 review_record_id uuid not null unique, patient_id uuid not null,
 reviewer_user_id uuid not null, remarks text not null check(length(btrim(remarks)) between 1 and 4000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(source_record_id,reviewer_user_id)
);
alter table public.formulary enable row level security;
alter table public.prescriptions enable row level security;
alter table public.report_reviews enable row level security;
revoke all on public.formulary,public.prescriptions,public.report_reviews from public,anon,authenticated;

create function public.c_clinical_actor(p uuid, permission text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb := public.c_clinical_context(p,permission);
begin
  if p is null or a is null or coalesce(a->>'allowed','false')<>'true'
    or coalesce(a->>'userId','')='' or coalesce(a->>'patientId','')<>p::text
    or not coalesce(a->>'role'='doctor' or (permission='medications_read' and a->>'role'='patient'),false)
    or (a->>'role'='doctor' and (coalesce(a->>'workplaceId','')='' or coalesce(a->>'sessionId','')='')) then
    raise exception 'FORBIDDEN'; end if;
  return a;
end $$;

create function public.c_sample_warnings(p uuid, drug_key text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare tags jsonb; sample_class text;
begin
  -- B must return NULL unless both demo deployment and patient are explicitly
  -- allowlisted fictional fixtures. Do not infer real allergies here.
  tags := public.c_demo_allergy_tags(p);
  if tags is null or jsonb_typeof(tags)<>'array' then raise exception 'DEMO_ONLY'; end if;
  select f.demo_class into sample_class from public.formulary f where f.drug_key=$2;
  if not found then raise exception 'VALIDATION_FAILED'; end if;
  if tags ? 'demo-penicillin-allergy' and sample_class='demo-penicillin-class' then
    return jsonb_build_array(jsonb_build_object(
      'code','DEMO_ALLERGY_MATCH','severity','severe',
      'message','Fictional demo allergy match. Review the sample warning before continuing.'));
  end if;
  return '[]'::jsonb;
end $$;

create function public.check_prescription_safety(patient_id uuid,drug text,dose text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb := public.c_clinical_actor($1,'clinical_write'); w jsonb;
begin
  if coalesce(length(btrim($3)),0) not between 1 and 100 then raise exception 'VALIDATION_FAILED'; end if;
  w := public.c_sample_warnings($1,$2);
  perform public.c_clinical_event('prescription.safety_checked',jsonb_build_object('patientId',$1));
  return w;
end $$;

create function public.create_prescription(patient_id uuid,payload jsonb,override_reason text default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
 a jsonb := public.c_clinical_actor($1,'clinical_write');
 w jsonb; d public.formulary; rec uuid; r public.prescriptions; clean jsonb;
 k text; parsed_date date;
begin
  if payload is null or jsonb_typeof(payload)<>'object' then raise exception 'VALIDATION_FAILED'; end if;
  foreach k in array array['drug','strength','dose','route','frequency','duration','startDate'] loop
    if coalesce(jsonb_typeof(payload->k),'')<>'string' or coalesce(length(btrim(payload->>k)),0) not between 1 and 100 then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  if coalesce(length(btrim(payload->>'instructions')),0)>2000 or coalesce(length(btrim($3)),0)>1000 then raise exception 'VALIDATION_FAILED'; end if;
  if payload->>'startDate' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'VALIDATION_FAILED'; end if;
  begin
    parsed_date := (payload->>'startDate')::date;
    if to_char(parsed_date,'YYYY-MM-DD')<>payload->>'startDate' then raise exception 'VALIDATION_FAILED'; end if;
  exception when invalid_datetime_format or datetime_field_overflow then raise exception 'VALIDATION_FAILED'; end;
  -- Serialize checks and saves for the same patient to prevent concurrent duplicate bypass.
  perform pg_advisory_xact_lock(hashtextextended('c-rx:'||$1::text,0));
  a := public.c_clinical_actor($1,'clinical_write');
  -- Re-check at save on the server, not just at the UI check.
  w := public.c_sample_warnings($1,payload->>'drug');
  if exists(select 1 from jsonb_array_elements(w) x where x->>'severity'='severe')
    and coalesce(length(btrim($3)),0)<15 then raise exception 'OVERRIDE_REQUIRED'; end if;
  select * into strict d from public.formulary f where f.drug_key=payload->>'drug';
  clean := jsonb_build_object('drug',d.label,'drugKey',d.drug_key,'strength',btrim(payload->>'strength'),
    'dose',btrim(payload->>'dose'),'route',btrim(payload->>'route'),'frequency',btrim(payload->>'frequency'),
    'duration',btrim(payload->>'duration'),'startDate',parsed_date,'instructions',coalesce(btrim(payload->>'instructions'),''),
    'status','active','fictionalDemo',true);
  -- B owns record source, visibility and versioning. A supplies authoritative context.
  rec := public.c_clinical_write_record($1,'prescription',clean,a);
  if rec is null then raise exception 'RECORD_NOT_CONFIRMED'; end if;
  insert into public.prescriptions(patient_id,prescriber_user_id,workplace_id,record_id,drug_id,details,override_reason)
    values($1,(a->>'userId')::uuid,(a->>'workplaceId')::uuid,rec,d.id,clean,
      case when jsonb_array_length(w)>0 then nullif(btrim($3),'') else null end) returning * into r;
  perform public.c_clinical_event('prescription.created',jsonb_build_object('prescriptionId',r.id,'recordId',rec,'patientId',$1));
  if jsonb_array_length(w)>0 then
    perform public.c_clinical_event('prescription.override',jsonb_build_object('prescriptionId',r.id,'patientId',$1,'reason',r.override_reason));
  end if;
  return jsonb_build_object('id',r.id,'status',r.status);
end $$;

create function public.get_active_medications(patient_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb := public.c_clinical_actor($1,'medications_read'); result jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'drug',r.details->>'drug','strength',r.details->>'strength',
    'dose',r.details->>'dose','route',r.details->>'route','frequency',r.details->>'frequency','status',r.status,
    'canStop',a->>'role'='doctor' and r.prescriber_user_id::text=a->>'userId') order by r.created_at desc),'[]'::jsonb)
    into result from public.prescriptions r where r.patient_id=$1 and r.status='active'
      and coalesce(public.c_clinical_visible_record(r.record_id),false);
  perform public.c_clinical_event('prescription.active_list_read',jsonb_build_object('patientId',$1));
  return result;
end $$;

create function public.stop_prescription(id uuid,reason text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare r public.prescriptions; a jsonb;
begin
  select * into r from public.prescriptions p where p.id=$1 for update;
  if not found then raise exception 'FORBIDDEN'; end if;
  a := public.c_clinical_actor(r.patient_id,'clinical_write');
  if r.prescriber_user_id::text<>a->>'userId' or not coalesce(public.c_clinical_visible_record(r.record_id),false) then raise exception 'FORBIDDEN'; end if;
  if r.status<>'active' then raise exception 'INVALID_TRANSITION'; end if;
  if coalesce(length(btrim($2)),0) not between 1 and 1000 then raise exception 'VALIDATION_FAILED'; end if;
  if public.c_demo_allergy_tags(r.patient_id) is null then raise exception 'DEMO_ONLY'; end if;
  -- B bridge must append/update the canonical version without losing history.
  perform public.c_clinical_stop_record(r.record_id,btrim($2));
  update public.prescriptions p set status='stopped',stop_reason=btrim($2),stopped_at=clock_timestamp(),updated_at=clock_timestamp()
    where p.id=$1 returning * into r;
  perform public.c_clinical_event('prescription.stopped',jsonb_build_object('prescriptionId',r.id,'recordId',r.record_id,'patientId',r.patient_id));
  return jsonb_build_object('id',r.id,'status',r.status);
end $$;

create function public.create_report_review(record_id uuid,remarks text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare target jsonb; p uuid; a jsonb; rec uuid; review public.report_reviews;
begin
  -- B resolves only active, authorized shared reports or report uploads, and
  -- must check current session/visibility. Never read arbitrary original bytes.
  target := public.c_clinical_report_target($1);
  if target is null or coalesce(target->>'eligible','false')<>'true' or coalesce(target->>'patientId','')='' then raise exception 'FORBIDDEN'; end if;
  p := (target->>'patientId')::uuid;
  a := public.c_clinical_actor(p,'clinical_write');
  if coalesce(length(btrim($2)),0) not between 1 and 4000 then raise exception 'VALIDATION_FAILED'; end if;
  if exists(select 1 from public.report_reviews x where x.source_record_id=$1 and x.reviewer_user_id::text=a->>'userId') then raise exception 'INVALID_TRANSITION'; end if;
  rec := public.c_clinical_write_record(p,'report_review',jsonb_build_object('sourceRecordId',$1,'remarks',btrim($2)),a);
  if rec is null then raise exception 'RECORD_NOT_CONFIRMED'; end if;
  insert into public.report_reviews(source_record_id,review_record_id,patient_id,reviewer_user_id,remarks)
    values($1,rec,p,(a->>'userId')::uuid,btrim($2)) returning * into review;
  -- Update review metadata only, never original source, file or payload.
  perform public.c_clinical_mark_reviewed($1,rec);
  perform public.c_clinical_event('report.reviewed',jsonb_build_object('sourceRecordId',$1,'reviewRecordId',rec,'patientId',p));
  return jsonb_build_object('id',review.id,'recordId',rec);
exception when unique_violation then raise exception 'INVALID_TRANSITION';
end $$;

revoke all on function public.c_clinical_actor(uuid,text),public.c_sample_warnings(uuid,text) from public,anon,authenticated;
revoke all on function public.check_prescription_safety(uuid,text,text),public.create_prescription(uuid,jsonb,text),
 public.get_active_medications(uuid),public.stop_prescription(uuid,text),public.create_report_review(uuid,text) from public,anon,authenticated;
grant execute on function public.check_prescription_safety(uuid,text,text),public.create_prescription(uuid,jsonb,text),
 public.get_active_medications(uuid),public.stop_prescription(uuid,text),public.create_report_review(uuid,text) to authenticated;

-- 20261219130000_c_patient_read.sql
-- Module C proposed read/summary migration. Apply only after approved A/B bridges.
-- No new patient record store, no direct access to B tables, no service key in UI.

do $$ begin
  if to_regprocedure('public.c_clinical_context(uuid,text)') is null
    or to_regprocedure('public.c_clinical_visible_record(uuid)') is null
    or to_regprocedure('public.c_clinical_event(text,jsonb)') is null
    or to_regprocedure('public.c_doctor_shared_details(uuid,uuid,uuid)') is null
  then raise exception 'Approved A/B patient read bridges required'; end if;
end $$;
-- Store only identity/scope metadata and content digest, never a duplicate chart.
create table public.c_summary_previews (
  id uuid primary key default gen_random_uuid(), user_id uuid not null,
  patient_id uuid not null, session_id uuid not null, workplace_id uuid not null,
  fingerprint bytea not null check(octet_length(fingerprint)=32),
  generated_at timestamptz not null, expires_at timestamptz not null,
  exported_at timestamptz, check(expires_at>generated_at)
);
create index c_summary_preview_expiry on public.c_summary_previews(expires_at);
alter table public.c_summary_previews enable row level security;
revoke all on public.c_summary_previews from public,anon,authenticated,service_role;

-- A must derive context from the signed-in account; client sends only selected IDs.
create function public.c_patient_read_scope(p uuid,s uuid,permission text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb; expiry timestamptz;
begin
  if p is null or s is null or permission not in ('chart_read','report_read','medical_summary_preview','medical_summary_export') then raise exception 'FORBIDDEN'; end if;
  a := public.c_clinical_context(p,permission);
  if a is null or a->>'allowed' is distinct from 'true' or a->>'role' is distinct from 'doctor'
    or a->>'active' is distinct from 'true' or a->>'routeType' is distinct from 'appointment'
    or a->>'patientId' is distinct from p::text or a->>'sessionId' is distinct from s::text
    or nullif(a->>'userId','') is null or nullif(a->>'workplaceId','') is null
    or nullif(a->>'patientLabel','') is null or nullif(a->>'maskedRef','') is null
    or nullif(a->>'visit','') is null then raise exception 'FORBIDDEN'; end if;
  -- Reject malformed context, including unbounded expiry.
  expiry := (a->>'expiresAt')::timestamptz;
  if expiry is null or not isfinite(expiry) or expiry<=clock_timestamp() then raise exception 'FORBIDDEN'; end if;
  perform (a->>'userId')::uuid,(a->>'workplaceId')::uuid;
  return a;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then raise exception 'FORBIDDEN';
end $$;

create function public.c_patient_read_snapshot(p uuid,s uuid,permission text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare a jsonb; latest jsonb; raw jsonb; d jsonb; r jsonb; f jsonb; fact_list jsonb;
  route jsonb; clean jsonb := '[]'::jsonb; records jsonb := '[]'::jsonb;
  rid uuid; seen uuid[] := array[]::uuid[];
begin
  a := public.c_patient_read_scope(p,s,permission);
  -- B must return a COMPLETE single authorized snapshot, not a raw table or partial page.
  raw := public.c_doctor_shared_details(p,s,(a->>'workplaceId')::uuid);
  if raw is null or jsonb_typeof(raw)<>'array' then raise exception 'RECORDS_UNAVAILABLE'; end if;
  for d in select x from jsonb_array_elements(raw) x order by x#>>'{record,date}',x#>>'{record,id}' loop
    r := d->'record';
    if jsonb_typeof(r) is distinct from 'object' or r->>'patientId' is distinct from p::text
      or r->>'sessionId' is distinct from s::text or r->>'visibility' is distinct from 'shared'
      or r->>'status' is distinct from 'active'
      or coalesce(r->>'kind','') not in ('consultation','diagnosis','prescription','lab','imaging','upload')
      or coalesce(r->>'source','') not in ('hospital_verified','clinic_verified','lab_submitted','patient_uploaded')
      or jsonb_typeof(r->'title') is distinct from 'string' or jsonb_typeof(r->'date') is distinct from 'string'
      or (r ? 'bodyRegion' and jsonb_typeof(r->'bodyRegion') not in ('string','null'))
      or length(coalesce(r->>'bodyRegion',''))>100
      or jsonb_typeof(d->'facts') is distinct from 'array' then raise exception 'RECORDS_UNAVAILABLE'; end if;
    rid := (r->>'id')::uuid;
    if rid is null or rid=any(seen) or not coalesce(public.c_clinical_visible_record(rid),false) then raise exception 'RECORDS_UNAVAILABLE'; end if;
    seen := array_append(seen,rid);
    -- Rebuild a strict allowlist: never forward extra fields or private file references.
    r := jsonb_build_object('id',rid,'patientId',p,'sessionId',s,'title',r->>'title','date',r->>'date',
      'kind',r->>'kind','source',r->>'source','visibility','shared','status','active','reviewed',coalesce(r->'reviewed'='true'::jsonb,false),'bodyRegion',nullif(btrim(r->>'bodyRegion'),''));
    fact_list := '[]'::jsonb;
    for f in select x from jsonb_array_elements(d->'facts') x loop
      if coalesce(f->>'section','') not in ('history','conditions','currentMedications','previousMedications','allergies','consultations','laboratory','notes','uploads')
        or jsonb_typeof(f->'text') is distinct from 'string' then raise exception 'RECORDS_UNAVAILABLE'; end if;
      fact_list := fact_list||jsonb_build_array(jsonb_build_object('section',f->>'section','text',f->>'text'));
    end loop;
    records := records||jsonb_build_array(r);
    clean := clean||jsonb_build_array(jsonb_build_object('record',r,'facts',fact_list));
  end loop;
  latest := public.c_patient_read_scope(p,s,permission);
  if latest->>'userId' is distinct from a->>'userId' or latest->>'workplaceId' is distinct from a->>'workplaceId' then raise exception 'FORBIDDEN'; end if;
  route := jsonb_build_object('id',s,'patientId',p,'workplaceId',latest->>'workplaceId','label',latest->>'patientLabel',
    'maskedRef',latest->>'maskedRef','visit',latest->>'visit','expiresAt',latest->>'expiresAt','active',true);
  return jsonb_build_object('route',route,'records',records,'details',clean,'userId',latest->>'userId');
exception when invalid_text_representation then raise exception 'RECORDS_UNAVAILABLE';
end $$;

-- Deterministic server document. Exact facts only; no AI or inferred medication status.
create function public.c_medical_summary_document(snapshot jsonb,generated timestamptz) returns jsonb
language plpgsql stable set search_path=pg_catalog,pg_temp set timezone='UTC' as $$
declare sections jsonb := '[]'::jsonb; entries jsonb; d jsonb; f jsonb; r jsonb; key text; heading text; fallback text; source text; item text;
begin
  for key,heading in select * from (values
    ('history','Medical history'),('conditions','Diagnoses and health conditions'),('currentMedications','Current medications'),
    ('previousMedications','Previous medications'),('allergies','Known allergies'),('consultations','Previous consultations'),
    ('laboratory','Laboratory reports and results'),('notes','Clinical notes'),('uploads','Patient uploads')) v loop
    entries := '[]'::jsonb;
    for d in select x from jsonb_array_elements(snapshot->'details') x loop
      r:=d->'record';
      source:=case r->>'source' when 'hospital_verified' then 'Hospital verified' when 'clinic_verified' then 'Clinic verified' when 'lab_submitted' then 'Lab submitted' when 'patient_uploaded' then 'Patient uploaded' end;
      fallback:=case r->>'kind' when 'consultation' then 'consultations' when 'diagnosis' then 'conditions' when 'lab' then 'laboratory' when 'imaging' then 'laboratory' when 'upload' then 'uploads' end;
      for f in select x from jsonb_array_elements(d->'facts') x where x->>'section'=key and btrim(x->>'text')<>'' loop
        entries:=entries||jsonb_build_array(jsonb_build_object('text',f->>'text','source',source,'recordTitle',r->>'title','date',r->>'date'));
      end loop;
      item:=null;
      if fallback=key and not exists(select 1 from jsonb_array_elements(d->'facts') x where x->>'section'=key and btrim(x->>'text')<>'') then
        item:='Record available; details: No information available.';
      end if;
      if key='notes' and r->>'kind'='prescription' and not exists(select 1 from jsonb_array_elements(d->'facts') x where x->>'section' in ('currentMedications','previousMedications') and btrim(x->>'text')<>'') then
        item:='Medication record available; current/previous status: No information available.';
      end if;
      if item is not null then entries:=entries||jsonb_build_array(jsonb_build_object('text',item,'source',source,'recordTitle',r->>'title','date',r->>'date')); end if;
    end loop;
    sections:=sections||jsonb_build_array(jsonb_build_object('key',key,'title',heading,'entries',entries));
  end loop;
  return jsonb_build_object('patientName',snapshot#>>'{route,label}','maskedRef',snapshot#>>'{route,maskedRef}','generatedAt',generated,'sections',sections);
end $$;

create function public.c_get_patient_chart(patient_id uuid,session_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare v jsonb;
begin
  v:=public.c_patient_read_snapshot($1,$2,'chart_read');
  perform public.c_clinical_event('patient.chart_read',jsonb_build_object('patientId',$1,'sessionId',$2));
  return jsonb_build_object('route',v->'route','records',v->'records','severeAllergy',null);
end $$;
create function public.c_get_record_detail(patient_id uuid,session_id uuid,record_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare v jsonb; d jsonb;
begin
  v:=public.c_patient_read_snapshot($1,$2,'report_read');
  select x into d from jsonb_array_elements(v->'details') x where x#>>'{record,id}'=$3::text;
  if not found then raise exception 'FORBIDDEN'; end if;
  perform public.c_clinical_event('patient.record_read',jsonb_build_object('patientId',$1,'sessionId',$2,'recordId',$3));
  return d;
end $$;
create function public.c_prepare_medical_summary(patient_id uuid,session_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare v jsonb; doc jsonb; generated timestamptz; expiry timestamptz; rid uuid; who uuid;
begin
  v:=public.c_patient_read_snapshot($1,$2,'medical_summary_preview');
  generated:=clock_timestamp(); expiry:=least(generated+interval '5 minutes',(v#>>'{route,expiresAt}')::timestamptz);
  if expiry<=generated then raise exception 'FORBIDDEN'; end if;
  who:=(v->>'userId')::uuid;
  doc:=public.c_medical_summary_document(v,generated);
  -- Expire old metadata for this user; production maintenance can purge all expired rows.
  delete from public.c_summary_previews t where t.user_id=who and t.expires_at<=generated;
  insert into public.c_summary_previews(user_id,patient_id,session_id,workplace_id,fingerprint,generated_at,expires_at)
  values(who,$1,$2,(v#>>'{route,workplaceId}')::uuid,sha256(convert_to((v->'details')::text||((doc-'generatedAt')::text),'UTF8')),generated,expiry)
  returning id into rid;
  perform public.c_clinical_event('patient.summary_preview',jsonb_build_object('patientId',$1,'sessionId',$2,'previewId',rid,'recordCount',jsonb_array_length(v->'records')));
  return jsonb_build_object('previewId',rid,'expiresAt',expiry,'route',v->'route','summary',doc);
end $$;
create function public.c_authorize_medical_summary_download(preview_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare p public.c_summary_previews; v jsonb; a jsonb; doc jsonb; digest_now bytea;
begin
  select * into p from public.c_summary_previews t where t.id=$1 for update;
  if not found or p.expires_at<=clock_timestamp() or p.exported_at is not null then raise exception 'FORBIDDEN'; end if;
  a:=public.c_patient_read_scope(p.patient_id,p.session_id,'medical_summary_export');
  if a->>'userId' is distinct from p.user_id::text or a->>'workplaceId' is distinct from p.workplace_id::text then raise exception 'FORBIDDEN'; end if;
  v:=public.c_patient_read_snapshot(p.patient_id,p.session_id,'medical_summary_export');
  if v->>'userId' is distinct from p.user_id::text or v#>>'{route,workplaceId}' is distinct from p.workplace_id::text
    or p.expires_at<=clock_timestamp() or p.exported_at is not null then raise exception 'FORBIDDEN'; end if;
  doc:=public.c_medical_summary_document(v,p.generated_at);
  digest_now:=sha256(convert_to((v->'details')::text||((doc-'generatedAt')::text),'UTF8'));
  if digest_now<>p.fingerprint then raise exception 'SUMMARY_CHANGED'; end if;
  update public.c_summary_previews t set exported_at=clock_timestamp() where t.id=$1;
  -- Audit authorization, not proof that the browser wrote a file. No medical facts in the log.
  perform public.c_clinical_event('patient.summary_export_authorized',jsonb_build_object('patientId',p.patient_id,'sessionId',p.session_id,'previewId',p.id,'recordCount',jsonb_array_length(v->'records')));
  return jsonb_build_object('previewId',p.id,'expiresAt',p.expires_at,'route',v->'route','summary',doc);
end $$;
revoke all on function public.c_patient_read_scope(uuid,uuid,text),public.c_patient_read_snapshot(uuid,uuid,text),public.c_medical_summary_document(jsonb,timestamptz) from public,anon,authenticated,service_role;
revoke all on function public.c_get_patient_chart(uuid,uuid),public.c_get_record_detail(uuid,uuid,uuid),public.c_prepare_medical_summary(uuid,uuid),public.c_authorize_medical_summary_download(uuid) from public,anon,authenticated,service_role;
-- P1 summary endpoints remain revoked.
grant execute on function public.c_get_patient_chart(uuid,uuid),public.c_get_record_detail(uuid,uuid,uuid) to authenticated;

-- 20261222120000_b_secure_attachment_signing.sql
-- B attachment signing capability. Browser callers receive only a short-lived opaque ticket.
-- Storage paths are resolved only by the service-role Edge signer.


do $$ begin
  if to_regprocedure('public.b_get_my_attachment_path(uuid)') is null
     or to_regprocedure('public.c_clinical_context(uuid,text)') is null
     or to_regprocedure('public.c_clinical_report_target(uuid)') is null
     or to_regprocedure('carelink_private.b_doctor_clinical_context(uuid,uuid,uuid,text)') is null then
    raise exception 'Reviewed A/B/C attachment authorization bridges are required';
  end if;
end $$;

create table carelink_private.b_attachment_download_grants (
  ticket uuid primary key default gen_random_uuid(),
  attachment_id uuid not null references public.b_record_attachments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  login_id uuid not null references carelink_private.logins(id) on delete cascade,
  audience text not null check (audience in ('patient','doctor')),
  patient_id uuid not null references public.patients(id) on delete cascade,
  storage_path text not null,
  storage_bucket text not null,
  session_id uuid references public.access_sessions(id) on delete cascade,
  workplace_id uuid,
  access_expires_at timestamptz not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz not null default statement_timestamp(),
  check ((audience='doctor') = (session_id is not null and workplace_id is not null)),
  check (expires_at <= access_expires_at)
);
alter table carelink_private.b_attachment_download_grants enable row level security;
revoke all on carelink_private.b_attachment_download_grants from public,anon,authenticated,service_role;

-- The legacy patient helper exposes object_path and is no longer needed by the
-- client. Keep it unavailable to every API role; the Edge signer uses tickets.
revoke all on function public.b_get_my_attachment_path(uuid) from public,anon,authenticated,service_role;

-- Internal resolver. It derives the actor and current login from the caller JWT,
-- then returns data only to the trusted SECURITY DEFINER routines below.
create function carelink_private.b_attachment_download_scope(
  p_attachment_id uuid,p_expected_session_id uuid default null,p_expected_workplace_id uuid default null
)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $scope$
declare l carelink_private.logins; p uuid; r public.b_medical_records%rowtype;
  a jsonb; target jsonb; deadline timestamptz; f public.b_record_attachments%rowtype;
begin
  l:=carelink_private.require_login();
  if l.site<>'portal' or p_attachment_id is null then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select * into f from public.b_record_attachments where id=p_attachment_id;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;

  if l.role='patient' then
    if p_expected_session_id is not null or p_expected_workplace_id is not null then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    select id into p from public.patients where user_id=l.user_id;
    if p is null or not exists(select from public.role_assignments x
      where x.user_id=l.user_id and x.role='patient' and x.status='active'
        and x.context_type is null and x.context_id is null) then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    deadline:=l.expires_at;
    if exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=p
        and x.status='pending_patient' and x.expires_at>statement_timestamp()
        and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine') then
      select least(l.expires_at,x.expires_at) into deadline from public.b_report_submissions x
        where x.id=f.submission_id and x.patient_id=p;
    end if;
    if not (
      exists(select from public.b_medical_records x where x.id=f.record_id and x.patient_id=p
        and x.status='active' and f.storage_bucket in ('medical-files','b-private-reports'))
      or exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=p
        and x.status='pending_patient' and x.expires_at>statement_timestamp()
        and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine')
    ) then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
    return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','patient',
      'patientId',p,'sessionId',null,'workplaceId',null,'accessExpiresAt',deadline);
  end if;

  if l.role<>'doctor' or l.context_id is null or l.context_type not in ('hospital','clinic')
     or p_expected_session_id is null or p_expected_workplace_id is null
     or l.context_id is distinct from p_expected_workplace_id
     or f.record_id is null or f.storage_bucket<>'medical-files' then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  select * into r from public.b_medical_records x where x.id=f.record_id and x.status='active'
    and x.visibility='shared' and x.record_type in ('lab','imaging');
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  a:=public.c_clinical_context(r.patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(r.patient_id,(a->>'sessionId')::uuid,
    l.context_id,'report_read');
  if a->>'workplaceId' is distinct from l.context_id::text
     or a->>'sessionId' is distinct from p_expected_session_id::text then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  target:=public.c_clinical_report_target(r.id);
  if target->>'eligible' is distinct from 'true' or target->>'patientId' is distinct from r.patient_id::text then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  begin deadline:=(a->>'expiresAt')::timestamptz;
  exception when others then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end;
  if deadline is null or not isfinite(deadline) or deadline<=statement_timestamp() then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','doctor',
    'patientId',r.patient_id,'sessionId',a->'sessionId','workplaceId',a->'workplaceId',
    'accessExpiresAt',deadline);
end;
$scope$;
revoke all on function carelink_private.b_attachment_download_scope(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

-- Retain this established API name for the Edge Function, but return no bucket or
-- Storage path. The UUID ticket is a one-use capability and is bound to this login.
create function carelink_private.b_create_attachment_download_ticket(
  p_attachment_id uuid,p_session_id uuid,p_workplace_id uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $prepare$
declare scope jsonb; l carelink_private.logins; token uuid; access_deadline timestamptz; ticket_deadline timestamptz;
begin
  l:=carelink_private.require_login();
  scope:=carelink_private.b_attachment_download_scope(p_attachment_id,p_session_id,p_workplace_id);
  access_deadline:=(scope->>'accessExpiresAt')::timestamptz;
  ticket_deadline:=least(access_deadline,statement_timestamp()+interval '2 minutes');
  if ticket_deadline<=statement_timestamp() then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  insert into carelink_private.b_attachment_download_grants(
    attachment_id,user_id,login_id,audience,patient_id,storage_path,storage_bucket,
    session_id,workplace_id,access_expires_at,expires_at)
  values(p_attachment_id,l.user_id,l.id,scope->>'audience',(scope->>'patientId')::uuid,
    scope->>'path',scope->>'bucket',nullif(scope->>'sessionId','')::uuid,
    nullif(scope->>'workplaceId','')::uuid,access_deadline,ticket_deadline)
  returning ticket into token;
  delete from carelink_private.b_attachment_download_grants
    where expires_at<statement_timestamp()-interval '1 hour';
  return jsonb_build_object('ticket',token,'audience',scope->>'audience','expiresAt',access_deadline,
    'sessionId',scope->'sessionId','workplaceId',scope->'workplaceId');
end;
$prepare$;
revoke all on function carelink_private.b_create_attachment_download_ticket(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

create or replace function public.b_get_my_attachment_location(p_attachment_id uuid)
returns jsonb language sql security definer set search_path=pg_catalog,public,carelink_private as $$
  select carelink_private.b_create_attachment_download_ticket($1,null,null)
$$;
revoke all on function public.b_get_my_attachment_location(uuid) from public,anon;
grant execute on function public.b_get_my_attachment_location(uuid) to authenticated;

create function public.b_get_my_attachment_location(
  p_attachment_id uuid,p_session_id uuid,p_workplace_id uuid
) returns jsonb language sql security definer set search_path=pg_catalog,public,carelink_private as $$
  select carelink_private.b_create_attachment_download_ticket($1,$2,$3)
$$;
revoke all on function public.b_get_my_attachment_location(uuid,uuid,uuid) from public,anon;
grant execute on function public.b_get_my_attachment_location(uuid,uuid,uuid) to authenticated;

-- The service role can exchange a ticket for one private path. The exchange is
-- single-use and independently rechecks login, assignment, session, and record state.
create function public.b_consume_attachment_download_ticket(p_ticket uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $consume$
declare g carelink_private.b_attachment_download_grants%rowtype; l carelink_private.logins;
  f public.b_record_attachments%rowtype; r public.b_medical_records%rowtype;
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  select * into g from carelink_private.b_attachment_download_grants
    where ticket=p_ticket and consumed_at is null and expires_at>statement_timestamp() for update;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select x.* into l from carelink_private.logins x join auth.sessions s on s.id=x.id and s.user_id=x.user_id
    where x.id=g.login_id and x.user_id=g.user_id and x.site='portal' and x.role=g.audience::public.user_role
      and x.ended_at is null and x.expires_at>statement_timestamp()
      and carelink_private.allowed(x.user_id,x.site,x.role,x.context_type,x.context_id);
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select * into f from public.b_record_attachments x where x.id=g.attachment_id;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;

  if g.audience='patient' then
    if not exists(select from public.patients p join public.profiles u on u.id=p.user_id and u.account_status='active'
      join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient' and ra.status='active'
        and ra.context_id is null and ra.context_type is null
      where p.id=g.patient_id and p.user_id=g.user_id)
      or f.object_path is distinct from g.storage_path or f.storage_bucket is distinct from g.storage_bucket
      or not (exists(select from public.b_medical_records x where x.id=f.record_id and x.patient_id=g.patient_id
          and x.status='active' and f.storage_bucket in ('medical-files','b-private-reports'))
        or exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=g.patient_id
          and x.status='pending_patient' and x.expires_at>statement_timestamp()
          and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine')) then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
  else
    select * into r from public.b_medical_records x where x.id=f.record_id and x.patient_id=g.patient_id
      and x.status='active' and x.visibility='shared' and x.record_type in ('lab','imaging');
    if not found or f.storage_bucket<>'medical-files' or f.storage_path is distinct from g.storage_path
      or f.storage_bucket is distinct from g.storage_bucket
      or not exists(select from public.access_sessions s where s.id=g.session_id and s.patient_id=g.patient_id
        and s.doctor_user_id=g.user_id and s.context_id=g.workplace_id and s.login_id=g.login_id
        and s.type='appointment' and s.appointment_id is not null and carelink_private.usable(s))
      or l.context_id is distinct from g.workplace_id
      or not exists(select from public.b_record_attachments x where x.id=f.id and x.record_id=r.id)
      or (r.record_source='lab_submitted' and not exists(select from public.b_report_submissions s
        where s.medical_record_id=r.id and s.patient_id=g.patient_id and s.status='accepted' and s.purge_completed_at is null))
      or r.record_source not in ('lab_submitted','patient_uploaded') then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    if g.access_expires_at<=statement_timestamp() then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  end if;
  update carelink_private.b_attachment_download_grants set consumed_at=statement_timestamp()
    where ticket=g.ticket and consumed_at is null;
  return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience',g.audience,
    'expiresAt',g.access_expires_at,'sessionId',g.session_id,'workplaceId',g.workplace_id);
end;
$consume$;
revoke all on function public.b_consume_attachment_download_ticket(uuid) from public,anon,authenticated;
grant execute on function public.b_consume_attachment_download_ticket(uuid) to service_role;

-- Revalidate under the original caller JWT after signing, and audit before the URL
-- can leave the Edge Function. Failure means the URL is discarded.
create function public.b_confirm_my_attachment_download(p_ticket uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $confirm$
declare g carelink_private.b_attachment_download_grants%rowtype; scope jsonb; l carelink_private.logins;
begin
  l:=carelink_private.require_login();
  select * into g from carelink_private.b_attachment_download_grants
    where ticket=p_ticket and user_id=l.user_id and login_id=l.id and consumed_at is not null
      and confirmed_at is null and expires_at>statement_timestamp() for update;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  scope:=carelink_private.b_attachment_download_scope(g.attachment_id,g.session_id,g.workplace_id);
  if scope->>'audience' is distinct from g.audience or scope->>'patientId' is distinct from g.patient_id::text
     or scope->>'sessionId' is distinct from g.session_id::text
     or scope->>'workplaceId' is distinct from g.workplace_id::text
     or scope->>'path' is distinct from g.storage_path or scope->>'bucket' is distinct from g.storage_bucket
     or (scope->>'accessExpiresAt')::timestamptz<=statement_timestamp() then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  perform public.log_audit('file.url_issued','record_attachment',g.attachment_id,
    case when g.audience='doctor' then jsonb_build_object('sessionId',g.session_id,'workplaceId',g.workplace_id)
      else '{}'::jsonb end);
  update carelink_private.b_attachment_download_grants set confirmed_at=statement_timestamp()
    where ticket=g.ticket and confirmed_at is null;
  return jsonb_build_object('audience',g.audience,'expiresAt',scope->'accessExpiresAt',
    'sessionId',g.session_id,'workplaceId',g.workplace_id);
end;
$confirm$;
revoke all on function public.b_confirm_my_attachment_download(uuid) from public,anon;
grant execute on function public.b_confirm_my_attachment_download(uuid) to authenticated;


-- 20261222130000_b_attachment_audit_cleanup.sql
-- Forward-only cleanup after secure attachment signing. Preserve all earlier
-- migrations and remove the obsolete caller-executable audit-only RPC.


do $require_secure_signing$
begin
  if to_regprocedure('public.b_confirm_my_attachment_download(uuid)') is null
     or to_regprocedure('public.b_log_my_attachment_url_issued(uuid)') is null then
    raise exception 'Secure attachment confirmation migration is required first';
  end if;
end;
$require_secure_signing$;

revoke all on function public.b_log_my_attachment_url_issued(uuid)
  from public,anon,authenticated,service_role;


-- 20261222140000_a_doctor_report_gate.sql
-- The Edge environment flag is independent. Only the migration owner may
-- change this switch. A missing row also disables doctor attachments.


create table carelink_private.a_doctor_report_gate (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
alter table carelink_private.a_doctor_report_gate enable row level security;
revoke all on carelink_private.a_doctor_report_gate from public, anon, authenticated, service_role;
insert into carelink_private.a_doctor_report_gate default values;

create function carelink_private.a_require_doctor_reports() returns void
language plpgsql security invoker set search_path=pg_catalog as $gate$
begin
  if not exists(select from carelink_private.a_doctor_report_gate where enabled) then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
end;
$gate$;
revoke all on function carelink_private.a_require_doctor_reports() from public,anon,authenticated,service_role;

create or replace function public.b_list_authorized_report_attachments(
  p_patient_id uuid,p_session_id uuid,p_workplace_id uuid,p_record_id uuid
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_files$
declare r public.b_medical_records%rowtype; a jsonb; target jsonb; deadline timestamptz;
begin
  perform carelink_private.a_require_doctor_reports();
  select * into r from public.b_medical_records where id=p_record_id;
  if not found or r.patient_id is distinct from p_patient_id or r.status<>'active' or r.visibility<>'shared'
     or r.record_type not in ('lab','imaging') then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  a:=public.c_clinical_context(p_patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(p_patient_id,p_session_id,p_workplace_id,'report_read');
  if a->>'sessionId' is distinct from p_session_id::text
     or a->>'workplaceId' is distinct from p_workplace_id::text then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  target:=public.c_clinical_report_target(p_record_id);
  if target->>'eligible' is distinct from 'true' or target->>'patientId' is distinct from p_patient_id::text then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  begin deadline:=(a->>'expiresAt')::timestamptz;
  exception when others then raise exception using errcode='42501',message='NO_ACTIVE_SESSION'; end;
  if deadline is null or not isfinite(deadline) or deadline<=statement_timestamp() then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  return jsonb_build_object(
    'patientId',p_patient_id,'sessionId',p_session_id,'workplaceId',p_workplace_id,
    'recordId',p_record_id,'expiresAt',deadline,
    'files',coalesce((select jsonb_agg(jsonb_build_object(
      'id',f.id,'name','report-'||f.id::text||case f.file_mime
        when 'application/pdf' then '.pdf' when 'image/jpeg' then '.jpg' else '.png' end,
      'mime',f.file_mime,'size',f.file_bytes) order by f.id)
      from public.b_record_attachments f
      where f.record_id=p_record_id and f.storage_bucket='medical-files'), '[]'::jsonb)
  );
end;
$b_files$;
revoke all on function public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid) to authenticated;

create or replace function carelink_private.b_attachment_download_scope(
  p_attachment_id uuid,p_expected_session_id uuid default null,p_expected_workplace_id uuid default null
)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $scope$
declare l carelink_private.logins; p uuid; r public.b_medical_records%rowtype;
  a jsonb; target jsonb; deadline timestamptz; f public.b_record_attachments%rowtype;
begin
  l:=carelink_private.require_login();
  if l.site<>'portal' or p_attachment_id is null then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select * into f from public.b_record_attachments where id=p_attachment_id;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;

  if l.role='patient' then
    if p_expected_session_id is not null or p_expected_workplace_id is not null then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    select id into p from public.patients where user_id=l.user_id;
    if p is null or not exists(select from public.role_assignments x
      where x.user_id=l.user_id and x.role='patient' and x.status='active'
        and x.context_type is null and x.context_id is null) then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    deadline:=l.expires_at;
    if exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=p
        and x.status='pending_patient' and x.expires_at>statement_timestamp()
        and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine') then
      select least(l.expires_at,x.expires_at) into deadline from public.b_report_submissions x
        where x.id=f.submission_id and x.patient_id=p;
    end if;
    if not (
      exists(select from public.b_medical_records x where x.id=f.record_id and x.patient_id=p
        and x.status='active' and f.storage_bucket in ('medical-files','b-private-reports'))
      or exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=p
        and x.status='pending_patient' and x.expires_at>statement_timestamp()
        and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine')
    ) then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
    return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','patient',
      'patientId',p,'sessionId',null,'workplaceId',null,'accessExpiresAt',deadline);
  end if;

  perform carelink_private.a_require_doctor_reports();
  if l.role<>'doctor' or l.context_id is null or l.context_type not in ('hospital','clinic')
     or p_expected_session_id is null or p_expected_workplace_id is null
     or l.context_id is distinct from p_expected_workplace_id
     or f.record_id is null or f.storage_bucket<>'medical-files' then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  select * into r from public.b_medical_records x where x.id=f.record_id and x.status='active'
    and x.visibility='shared' and x.record_type in ('lab','imaging');
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  a:=public.c_clinical_context(r.patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(r.patient_id,(a->>'sessionId')::uuid,
    l.context_id,'report_read');
  if a->>'workplaceId' is distinct from l.context_id::text
     or a->>'sessionId' is distinct from p_expected_session_id::text then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  target:=public.c_clinical_report_target(r.id);
  if target->>'eligible' is distinct from 'true' or target->>'patientId' is distinct from r.patient_id::text then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  begin deadline:=(a->>'expiresAt')::timestamptz;
  exception when others then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end;
  if deadline is null or not isfinite(deadline) or deadline<=statement_timestamp() then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','doctor',
    'patientId',r.patient_id,'sessionId',a->'sessionId','workplaceId',a->'workplaceId',
    'accessExpiresAt',deadline);
end;
$scope$;
revoke all on function carelink_private.b_attachment_download_scope(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

-- The service role can exchange a ticket for one private path. The exchange is
-- single-use and independently rechecks login, assignment, session, and record state.
create or replace function public.b_consume_attachment_download_ticket(p_ticket uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $consume$
declare g carelink_private.b_attachment_download_grants%rowtype; l carelink_private.logins;
  f public.b_record_attachments%rowtype; r public.b_medical_records%rowtype;
begin
  if auth.role() is distinct from 'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  select * into g from carelink_private.b_attachment_download_grants
    where ticket=p_ticket and consumed_at is null and expires_at>clock_timestamp() for update;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select x.* into l from carelink_private.logins x join auth.sessions s on s.id=x.id and s.user_id=x.user_id
    where x.id=g.login_id and x.user_id=g.user_id and x.site='portal' and x.role=g.audience::public.user_role
      and x.ended_at is null and x.expires_at>clock_timestamp()
      and carelink_private.allowed(x.user_id,x.site,x.role,x.context_type,x.context_id);
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select * into f from public.b_record_attachments x where x.id=g.attachment_id;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;

  if g.audience='patient' then
    if not exists(select from public.patients p join public.profiles u on u.id=p.user_id and u.account_status='active'
      join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient' and ra.status='active'
        and ra.context_id is null and ra.context_type is null
      where p.id=g.patient_id and p.user_id=g.user_id)
      or f.object_path is distinct from g.storage_path or f.storage_bucket is distinct from g.storage_bucket
      or not (exists(select from public.b_medical_records x where x.id=f.record_id and x.patient_id=g.patient_id
          and x.status='active' and f.storage_bucket in ('medical-files','b-private-reports'))
        or exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=g.patient_id
          and x.status='pending_patient' and x.expires_at>clock_timestamp()
          and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine')) then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
  else
    perform carelink_private.a_require_doctor_reports();
    select * into r from public.b_medical_records x where x.id=f.record_id and x.patient_id=g.patient_id
      and x.status='active' and x.visibility='shared' and x.record_type in ('lab','imaging');
    if not found or f.storage_bucket<>'medical-files' or f.object_path is distinct from g.storage_path
      or f.storage_bucket is distinct from g.storage_bucket
      or not exists(select from public.access_sessions s where s.id=g.session_id and s.patient_id=g.patient_id
        and s.doctor_user_id=g.user_id and s.context_id=g.workplace_id and s.login_id=g.login_id
        and s.type='appointment' and s.appointment_id is not null and carelink_private.usable(s))
      or l.context_id is distinct from g.workplace_id
      or not exists(select from public.b_record_attachments x where x.id=f.id and x.record_id=r.id)
      or (r.record_source='lab_submitted' and not exists(select from public.b_report_submissions s
        where s.medical_record_id=r.id and s.patient_id=g.patient_id and s.status='accepted' and s.purge_completed_at is null))
      or r.record_source not in ('lab_submitted','patient_uploaded') then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    if g.access_expires_at<=clock_timestamp() then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  end if;
  update carelink_private.b_attachment_download_grants set consumed_at=statement_timestamp()
    where ticket=g.ticket and consumed_at is null and expires_at>clock_timestamp();
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience',g.audience,
    'expiresAt',g.access_expires_at,'sessionId',g.session_id,'workplaceId',g.workplace_id);
end;
$consume$;
revoke all on function public.b_consume_attachment_download_ticket(uuid) from public,anon,authenticated;
grant execute on function public.b_consume_attachment_download_ticket(uuid) to service_role;

-- Revalidate under the original caller JWT after signing, and audit before the URL
-- can leave the Edge Function. Failure means the URL is discarded.
create or replace function public.b_confirm_my_attachment_download(p_ticket uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $confirm$
declare g carelink_private.b_attachment_download_grants%rowtype; scope jsonb; l carelink_private.logins;
begin
  l:=carelink_private.require_login();
  select * into g from carelink_private.b_attachment_download_grants
    where ticket=p_ticket and user_id=l.user_id and login_id=l.id and consumed_at is not null
      and confirmed_at is null and expires_at>clock_timestamp() for update;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  scope:=carelink_private.b_attachment_download_scope(g.attachment_id,g.session_id,g.workplace_id);
  if scope->>'audience' is distinct from g.audience or scope->>'patientId' is distinct from g.patient_id::text
     or scope->>'sessionId' is distinct from g.session_id::text
     or scope->>'workplaceId' is distinct from g.workplace_id::text
     or scope->>'path' is distinct from g.storage_path or scope->>'bucket' is distinct from g.storage_bucket
     or (scope->>'accessExpiresAt')::timestamptz<=statement_timestamp() then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  perform public.log_audit('file.url_issued','record_attachment',g.attachment_id,
    case when g.audience='doctor' then jsonb_build_object('sessionId',g.session_id,'workplaceId',g.workplace_id)
      else '{}'::jsonb end);
  update carelink_private.b_attachment_download_grants set confirmed_at=statement_timestamp()
    where ticket=g.ticket and confirmed_at is null and expires_at>clock_timestamp()
      and (scope->>'accessExpiresAt')::timestamptz>clock_timestamp();
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  return jsonb_build_object('audience',g.audience,'expiresAt',scope->'accessExpiresAt',
    'sessionId',g.session_id,'workplaceId',g.workplace_id);
end;
$confirm$;
revoke all on function public.b_confirm_my_attachment_download(uuid) from public,anon;
grant execute on function public.b_confirm_my_attachment_download(uuid) to authenticated;


commit;
