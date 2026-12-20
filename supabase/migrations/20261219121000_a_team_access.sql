-- A1 reserved bridge interval. Internal routines only. No public signup grant issuer.
-- Only a trusted evidence validator may stage an enrollment after verifying ownership,
-- private upload paths, identity, registration number, phone and consent.
create table carelink_private.doctor_enrollments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  email text not null check (email=lower(btrim(email)) and email<>''),
  full_name text not null check (length(btrim(full_name)) between 1 and 150),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  registration_number text not null check (registration_number=upper(btrim(registration_number)) and registration_number<>''),
  licence_path text not null,
  degree_path text not null,
  photo_path text not null,
  qualification text not null check (length(btrim(qualification)) between 1 and 150),
  specialty text not null check (length(btrim(specialty)) between 1 and 100),
  years_experience integer not null check (years_experience between 0 and 80),
  hospital_id uuid references public.hospitals(id),
  department text,
  consent_version text not null check (btrim(consent_version)<>''),
  expires_at timestamptz not null check (isfinite(expires_at)),
  check (hospital_id is null or coalesce(length(btrim(department)),0) between 1 and 120),
  check (licence_path<>degree_path and photo_path not in (licence_path,degree_path))
);
alter table carelink_private.doctor_enrollments enable row level security;
revoke all on carelink_private.doctor_enrollments from public,anon,authenticated,service_role;

-- Preserve evidence provenance and a minimal directory field without querying C's private tables.
create table carelink_private.doctor_evidence (
  doctor_id uuid primary key references public.doctors(id),
  photo_path text not null,
  specialty text not null
);
alter table carelink_private.doctor_evidence enable row level security;
revoke all on carelink_private.doctor_evidence from public,anon,authenticated,service_role;

create function public.c_prepare_doctor_registration(payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  e carelink_private.doctor_enrollments;
  doc uuid;
  verification uuid;
  path text;
  request_id uuid;
begin
  if jsonb_typeof(payload) is distinct from 'object'
    or payload - array['enrollmentId','qualification','specialty','yearsExperience','verificationConsent','workplace','hospitalId','department'] <> '{}'::jsonb
    or payload->'verificationConsent' is distinct from 'true'::jsonb
    then raise exception 'VALIDATION_FAILED'; end if;
  delete from carelink_private.doctor_enrollments
    where id=(payload->>'enrollmentId')::uuid and expires_at>clock_timestamp()
    returning * into e;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  if payload->>'workplace' is distinct from (case when e.hospital_id is null then 'independent' else 'hospital' end)
    or nullif(payload->>'hospitalId','') is distinct from e.hospital_id::text
    or nullif(payload->>'department','') is distinct from e.department
    or payload->'qualification' is distinct from to_jsonb(e.qualification)
    or payload->'specialty' is distinct from to_jsonb(e.specialty)
    or payload->'yearsExperience' is distinct from to_jsonb(e.years_experience)
    then raise exception 'VALIDATION_FAILED'; end if;
  foreach path in array array[e.licence_path,e.degree_path,e.photo_path] loop
    if path !~ ('^'||e.user_id::text||'/[a-zA-Z0-9_-]+[.](pdf|jpeg|jpg|png)$')
      then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  perform 1 from auth.users u where u.id=e.user_id and lower(u.email)=e.email
    and u.email_confirmed_at is not null and u.deleted_at is null for share;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  if e.hospital_id is not null then
    perform 1 from public.hospitals where id=e.hospital_id and account_status='active'
      and verification_status='approved' for share;
    if not found then raise exception 'FORBIDDEN'; end if;
    if to_regprocedure('public.d_enroll_affiliation(uuid,uuid,text)') is null
      then raise exception 'AFFILIATION_UNAVAILABLE'; end if;
  end if;
  insert into public.profiles(id,full_name,email,phone) values(e.user_id,e.full_name,e.email,e.phone);
  insert into public.doctors(user_id,registration_number) values(e.user_id,e.registration_number) returning id into doc;
  insert into public.role_assignments(user_id,role,status) values(e.user_id,'doctor','active');
  insert into public.consents(user_id,type,version) values(e.user_id,'doctor_verification',e.consent_version);
  insert into carelink_private.doctor_evidence values(doc,e.photo_path,e.specialty);
  insert into public.doctor_verifications(doctor_id,licence_path,degree_path)
    values(doc,e.licence_path,e.degree_path) returning id into verification;
  if e.hospital_id is not null then
    execute 'select public.d_enroll_affiliation($1,$2,$3)' into request_id using doc,e.hospital_id,e.department;
    if not exists(select from public.doctor_hospital_affiliations where id=request_id
      and doctor_id=doc and hospital_id=e.hospital_id and status='pending')
      then raise exception 'AFFILIATION_UNAVAILABLE'; end if;
  end if;
  perform public.log_audit('doctor.registration_pending','doctor',doc,'{}',e.user_id,'doctor');
  perform public.notify(r.user_id,'verification','Doctor verification pending','Review the pending application.',
    'doctor_verification',verification,'doctor-review:'||verification||':'||r.user_id)
    from public.role_assignments r join public.profiles p on p.id=r.user_id
    where r.role='main_admin' and r.status='active' and p.account_status='active';
  return jsonb_build_object('doctorId',doc,'licenceStatus','pending','affiliationStatus',
    case when e.hospital_id is null then 'not_requested' else 'pending' end);
end $$;

create function public.c_bookable_providers() returns jsonb
language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
begin
  perform public.c_booking_context();
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'doctorId',d.id,'approved',true,'active',true,'name',p.full_name,
    'specialty',coalesce(e.specialty,'Unspecified'),
    'location',jsonb_build_object('kind',w.kind,'name',w.name,'id',w.id)
  ) order by d.id,w.id),'[]'::jsonb)
  from public.doctors d join public.profiles p on p.id=d.user_id
  left join carelink_private.doctor_evidence e on e.doctor_id=d.id
  join lateral (
    select 'hospital'::public.context_type kind,h.id,h.name from public.doctor_hospital_affiliations a
      join public.hospitals h on a.hospital_id=h.id where a.doctor_id=d.id and a.status='approved'
    union
    select 'clinic'::public.context_type,c.id,c.name from public.clinic_locations c where c.doctor_id=d.id
  ) w on public.has_doctor_privilege(d.id,w.kind,w.id));
end $$;
revoke all on function public.c_prepare_doctor_registration(jsonb),public.c_bookable_providers()
  from public,anon,authenticated,service_role;

-- Keep the original authorization checks for medications and clinical mutations.
alter function public.c_clinical_context(uuid,text) set schema carelink_private;
alter function public.c_clinical_event(text,jsonb) set schema carelink_private;
create function public.c_clinical_context(patient uuid, permission text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  ctx jsonb;
  details jsonb;
begin
  if permission in ('chart_read','report_read','medical_summary_preview','medical_summary_export') then
    -- The existing clinical_write gate requires an active appointment and excludes emergency access.
    ctx := carelink_private.c_clinical_context(patient,'clinical_write');
    select jsonb_build_object('patientLabel',u.full_name,'maskedRef','••••'||right(p.carelink_id,4),
      'active',true,'routeType','appointment','visit','Appointment',
      'expiresAt',least(l.expires_at,s.expires_at,s.last_activity_at+interval '15 minutes'))
      into details
      from public.access_sessions s join carelink_private.logins l on l.id=s.login_id
      join public.patients p on p.id=s.patient_id join public.profiles u on u.id=p.user_id
      where s.id=(ctx->>'sessionId')::uuid and s.patient_id=patient and s.appointment_id is not null
        and s.type='appointment' and carelink_private.usable(s);
    if details is null or (details->>'expiresAt')::timestamptz<=clock_timestamp()
      then raise exception 'NO_ACTIVE_SESSION'; end if;
    return ctx||details;
  end if;
  return carelink_private.c_clinical_context(patient,permission);
end $$;

create function public.c_clinical_event(action text,payload jsonb) returns void
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  permission text := case action when 'patient.chart_read' then 'chart_read'
    when 'patient.record_read' then 'report_read'
    when 'patient.summary_preview' then 'medical_summary_preview'
    when 'patient.summary_export_authorized' then 'medical_summary_export' end;
  ctx jsonb;
  target uuid;
  entity text;
begin
  if permission is null then
    perform carelink_private.c_clinical_event(action,payload);
    return;
  end if;
  ctx := public.c_clinical_context((payload->>'patientId')::uuid,permission);
  if ctx->>'sessionId' is distinct from payload->>'sessionId' then raise exception 'NO_ACTIVE_SESSION'; end if;
  if permission='chart_read' then entity:='patient'; target:=(ctx->>'patientId')::uuid;
  elsif permission='report_read' then entity:='record'; target:=(payload->>'recordId')::uuid;
  else entity:='summary_preview'; target:=(payload->>'previewId')::uuid; end if;
  if target is null then raise exception 'VALIDATION_FAILED'; end if;
  perform public.log_audit(action,entity,target,jsonb_build_object(
    'sessionId',ctx->'sessionId','workplaceId',ctx->'workplaceId'));
end $$;
revoke all on function public.c_clinical_context(uuid,text), public.c_clinical_event(text,jsonb)
  from public,anon,authenticated,service_role;
