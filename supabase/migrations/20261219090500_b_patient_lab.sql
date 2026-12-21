-- Module B additive schema. Apply after 000_core.sql.
-- Direct browser table access stays disabled; use authenticated B RPCs/Edge Functions.
create table public.b_patient_details (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  patient_id uuid not null unique references public.patients(id) on delete cascade,
  date_of_birth date not null,
  gender text not null check (gender in ('female','male','other','prefer_not_to_say')),
  identity_type text not null check (identity_type in ('cnic','b_form','passport')),
  address text not null default '',
  emergency_contact jsonb not null default '{}'::jsonb check (jsonb_typeof(emergency_contact) = 'object'),
  check (date_of_birth <= current_date)
);

create table public.b_health_profiles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  patient_id uuid not null unique references public.patients(id) on delete cascade,
  blood_group text not null default 'unknown',
  allergies jsonb not null default '[]'::jsonb check (jsonb_typeof(allergies) = 'array'),
  chronic_conditions jsonb not null default '[]'::jsonb check (jsonb_typeof(chronic_conditions) = 'array'),
  patient_medications jsonb not null default '[]'::jsonb check (jsonb_typeof(patient_medications) = 'array'),
  devices jsonb not null default '[]'::jsonb check (jsonb_typeof(devices) = 'array'),
  organ_donor boolean not null default false,
  pregnant boolean,
  emergency_contact jsonb not null default '{}'::jsonb check (jsonb_typeof(emergency_contact) = 'object')
);

create table public.b_medical_records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  record_type text not null check (record_type in ('consultation','diagnosis','prescription','lab','imaging','review')),
  record_source text not null check (record_source in ('hospital_verified','clinic_verified','lab_submitted','patient_uploaded')),
  review_status text check (review_status in ('unreviewed','reviewed_by_doctor')),
  visibility text not null default 'private' check (visibility in ('shared','private','private_until_shared')),
  event_date timestamptz not null,
  title text not null check (btrim(title) <> ''),
  provider text not null default '',
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  author_user_id uuid not null references public.profiles(id),
  org_type public.context_type,
  org_id uuid,
  episode_id uuid,
  body_region text,
  current_version integer not null default 1 check (current_version > 0),
  status text not null default 'active' check (status in ('active','quarantined'))
);
create index b_medical_records_patient_date on public.b_medical_records(patient_id, event_date desc, id);

create table public.b_record_versions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  record_id uuid not null references public.b_medical_records(id) on delete restrict,
  version integer not null check (version > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  changed_by uuid not null references public.profiles(id),
  reason text not null check (btrim(reason) <> ''),
  unique(record_id, version)
);

create table public.b_report_submissions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  patient_id uuid not null references public.patients(id) on delete restrict,
  laboratory_id uuid not null references public.laboratories(id) on delete restrict,
  submitted_by uuid not null references public.profiles(id),
  record_type text not null check (record_type in ('lab','imaging')),
  test_name text not null check (btrim(test_name) <> ''),
  test_date date not null,
  notes text,
  object_path text not null unique,
  file_mime text not null check (file_mime in ('application/pdf','image/jpeg','image/png')),
  file_bytes bigint not null check (file_bytes between 1 and 10485760),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'pending_patient' check (status in ('pending_patient','accepted','declined','expired','cancelled','failed')),
  submitted_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  purge_after timestamptz,
  purge_completed_at timestamptz,
  decided_at timestamptz,
  decision_reason text,
  medical_record_id uuid unique references public.b_medical_records(id) on delete restrict,
  check (expires_at = submitted_at + interval '7 days'),
  check ((status = 'accepted') = (medical_record_id is not null)),
  check (status <> 'declined' or purge_after is not null)
);
create index b_report_inbox_patient on public.b_report_submissions(patient_id, submitted_at desc);
create index b_report_inbox_lab on public.b_report_submissions(laboratory_id, submitted_at desc);
create index b_report_expiry on public.b_report_submissions(expires_at) where status = 'pending_patient';

create table public.b_record_attachments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  record_id uuid references public.b_medical_records(id) on delete restrict,
  submission_id uuid references public.b_report_submissions(id) on delete restrict,
  object_path text not null unique,
  file_mime text not null check (file_mime in ('application/pdf','image/jpeg','image/png')),
  file_bytes bigint not null check (file_bytes between 1 and 10485760),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  check (num_nonnulls(record_id, submission_id) = 1)
);

create table public.b_correction_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  record_id uuid not null references public.b_medical_records(id) on delete restrict,
  requested_by uuid not null references public.profiles(id),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  response_note text,
  responded_by uuid references public.profiles(id),
  responded_at timestamptz
);

do $$ declare t text; begin
  foreach t in array array['b_patient_details','b_health_profiles','b_medical_records','b_record_versions','b_report_submissions','b_record_attachments','b_correction_requests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
  end loop;
end $$;
grant select, insert, update, delete on table
  public.b_patient_details, public.b_health_profiles, public.b_medical_records,
  public.b_record_versions, public.b_report_submissions, public.b_record_attachments,
  public.b_correction_requests to service_role;

-- Private bucket. Authenticated clients have no direct storage permissions; B server
-- handlers must validate the active role, scan/validate bytes, and issue short URLs.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('b-private-reports', 'b-private-reports', false, 10485760,
        array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = 10485760,
  allowed_mime_types = array['application/pdf','image/jpeg','image/png'];
-- No storage.objects policy is added here: policies are permissive and a broad
-- shared policy could OR with a B denial. With no matching policy, authenticated
-- browser roles cannot access this bucket; trusted service_role handlers can.

comment on table public.b_report_submissions is 'B-owned report lifecycle metadata. File objects remain private; only trusted B handlers may access them.';
comment on column public.b_report_submissions.file_sha256 is 'Computed by trusted server after content-signature and malware checks; never trusted from browser input.';

create or replace function public.b_my_patient_id()
returns uuid language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_id uuid; v_context jsonb; v_role text; v_account_status text;
  v_context_type text; v_context_id text;
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'AUTH_REQUIRED'; end if;
  if to_regprocedure('public.resolve_active_role(public.user_role)') is null then
    raise exception using errcode = '55000', message = 'ACTIVE_ROLE_CONTEXT_SERVICE_UNAVAILABLE';
  end if;
  execute 'select to_jsonb(public.resolve_active_role($1::public.user_role))'
    into v_context using 'patient';
  v_role := coalesce(v_context->>'role', v_context->>'active_role');
  v_account_status := coalesce(v_context->>'accountStatus', v_context->>'account_status');
  v_context_type := coalesce(v_context->>'ctxType', v_context->>'ctx_type');
  v_context_id := coalesce(v_context->>'ctxId', v_context->>'ctx_id');
  if v_context is null or v_role is distinct from 'patient'
     or v_account_status is distinct from 'active'
     or not (v_context ? 'ctxType' or v_context ? 'ctx_type')
     or not (v_context ? 'ctxId' or v_context ? 'ctx_id')
     or v_context_type is not null or v_context_id is not null then
    raise exception using errcode = '42501', message = 'ACTIVE_PATIENT_CONTEXT_REQUIRED';
  end if;
  select p.id into v_id from public.patients p
    join public.profiles pr on pr.id = p.user_id and pr.account_status = 'active'
    join public.role_assignments ra on ra.user_id = p.user_id and ra.role = 'patient'
      and ra.status = 'active' and ra.context_type is null and ra.context_id is null
    where p.user_id = auth.uid();
  if v_id is null then raise exception using errcode = '42501', message = 'ACTIVE_PATIENT_REQUIRED'; end if;
  return v_id;
end;
$$;
revoke all on function public.b_my_patient_id() from public, anon;
grant execute on function public.b_my_patient_id() to authenticated;

create or replace function public.b_get_my_profile()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object('id', p.id, 'carelinkId', p.carelink_id,
    'fullName', pr.full_name, 'dateOfBirth', d.date_of_birth,
    'phone', coalesce(pr.phone, ''), 'email', pr.email, 'address', d.address)
  from public.patients p join public.profiles pr on pr.id = p.user_id
  join public.b_patient_details d on d.patient_id = p.id
  where p.id = public.b_my_patient_id()
$$;
revoke all on function public.b_get_my_profile() from public, anon;
grant execute on function public.b_get_my_profile() to authenticated;

create or replace function public.b_update_my_profile(p_fields jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := public.b_my_patient_id(); v_user uuid := auth.uid(); v_result jsonb;
begin
  if p_fields ? 'email' then raise exception using errcode = '0A000', message = 'EMAIL_CHANGE_REQUIRES_AUTH_SERVICE'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  update public.profiles set full_name = coalesce(nullif(p_fields->>'fullName',''), full_name),
    phone = case when p_fields ? 'phone' then nullif(p_fields->>'phone','') else phone end,
    updated_at = now() where id = v_user;
  update public.b_patient_details set
    date_of_birth = coalesce((p_fields->>'dateOfBirth')::date, date_of_birth),
    address = coalesce(p_fields->>'address', address), updated_at = now()
    where patient_id = v_patient;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.profile_update', 'patient', v_patient,
      jsonb_build_object('fields', (select jsonb_agg(k) from jsonb_object_keys(p_fields) k));
  select public.b_get_my_profile() into v_result;
  return v_result;
end;
$$;
revoke all on function public.b_update_my_profile(jsonb) from public, anon;
grant execute on function public.b_update_my_profile(jsonb) to authenticated;

create or replace function public.b_get_my_health_profile()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_strip_nulls(coalesce((select jsonb_build_object('bloodGroup', h.blood_group, 'allergies', h.allergies,
      'chronicConditions', h.chronic_conditions, 'medications', h.patient_medications,
      'devices', h.devices, 'organDonor', h.organ_donor, 'pregnant', h.pregnant,
      'emergencyContact', h.emergency_contact)
    from public.b_health_profiles h where h.patient_id = public.b_my_patient_id()),
    jsonb_build_object('bloodGroup','unknown','allergies','[]'::jsonb,'chronicConditions','[]'::jsonb,
      'medications','[]'::jsonb,'devices','[]'::jsonb,'organDonor',false,'pregnant',null,
      'emergencyContact',jsonb_build_object('name','','relation','','phone',''))))
$$;
revoke all on function public.b_get_my_health_profile() from public, anon;
grant execute on function public.b_get_my_health_profile() to authenticated;

create or replace function public.b_upsert_my_health_profile(p_profile jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := public.b_my_patient_id(); v_result jsonb;
begin
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  insert into public.b_health_profiles(patient_id, blood_group, allergies, chronic_conditions,
    patient_medications, devices, organ_donor, pregnant, emergency_contact)
  values (v_patient, coalesce(p_profile->>'bloodGroup','unknown'),
    coalesce(p_profile->'allergies','[]'::jsonb), coalesce(p_profile->'chronicConditions','[]'::jsonb),
    coalesce(p_profile->'medications','[]'::jsonb), coalesce(p_profile->'devices','[]'::jsonb),
    coalesce((p_profile->>'organDonor')::boolean,false), (p_profile->>'pregnant')::boolean,
    coalesce(p_profile->'emergencyContact','{}'::jsonb))
  on conflict (patient_id) do update set blood_group = excluded.blood_group,
    allergies = excluded.allergies, chronic_conditions = excluded.chronic_conditions,
    patient_medications = excluded.patient_medications, devices = excluded.devices,
    organ_donor = excluded.organ_donor, pregnant = excluded.pregnant,
    emergency_contact = excluded.emergency_contact, updated_at = now();
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.health_profile_update', 'patient', v_patient, '{}'::jsonb;
  select public.b_get_my_health_profile() into v_result;
  return v_result;
end;
$$;
revoke all on function public.b_upsert_my_health_profile(jsonb) from public, anon;
grant execute on function public.b_upsert_my_health_profile(jsonb) to authenticated;

create or replace function public.b_list_my_timeline(p_filters jsonb default '{}', p_page integer default 1)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := public.b_my_patient_id(); v_total integer; v_items jsonb;
begin
  if p_page < 1 or p_page > 10000 then raise exception using errcode = '22023', message = 'INVALID_PAGE'; end if;
  select count(*)::integer into v_total from public.b_medical_records r
    where r.patient_id = v_patient and r.status = 'active'
      and (p_filters->>'from' is null or r.event_date::date >= (p_filters->>'from')::date)
      and (p_filters->>'to' is null or r.event_date::date <= (p_filters->>'to')::date)
      and (p_filters->>'type' is null or r.record_type = p_filters->>'type')
      and (p_filters->>'doctorId' is null or r.author_user_id = (p_filters->>'doctorId')::uuid)
      and (p_filters->>'hospitalId' is null or (r.org_type = 'hospital' and r.org_id = (p_filters->>'hospitalId')::uuid))
      and (p_filters->>'labId' is null or (r.org_type = 'laboratory' and r.org_id = (p_filters->>'labId')::uuid))
      and (p_filters->>'episodeId' is null or r.episode_id = (p_filters->>'episodeId')::uuid)
      and (p_filters->>'bodyRegion' is null or r.body_region = p_filters->>'bodyRegion');
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'patientId', r.patient_id,
    'recordType', r.record_type, 'recordSource', r.record_source, 'reviewStatus', r.review_status,
    'visibility', r.visibility, 'eventDate', r.event_date, 'title', r.title, 'provider', r.provider)
    order by r.event_date desc, r.id), '[]'::jsonb) into v_items
    from (select * from public.b_medical_records r where r.patient_id = v_patient and r.status = 'active'
      and (p_filters->>'from' is null or r.event_date::date >= (p_filters->>'from')::date)
      and (p_filters->>'to' is null or r.event_date::date <= (p_filters->>'to')::date)
      and (p_filters->>'type' is null or r.record_type = p_filters->>'type')
      and (p_filters->>'doctorId' is null or r.author_user_id = (p_filters->>'doctorId')::uuid)
      and (p_filters->>'hospitalId' is null or (r.org_type = 'hospital' and r.org_id = (p_filters->>'hospitalId')::uuid))
      and (p_filters->>'labId' is null or (r.org_type = 'laboratory' and r.org_id = (p_filters->>'labId')::uuid))
      and (p_filters->>'episodeId' is null or r.episode_id = (p_filters->>'episodeId')::uuid)
      and (p_filters->>'bodyRegion' is null or r.body_region = p_filters->>'bodyRegion')
      order by r.event_date desc, r.id limit 25 offset ((p_page - 1) * 25)) r;
  return jsonb_build_object('items', v_items, 'total', v_total);
end;
$$;
revoke all on function public.b_list_my_timeline(jsonb,integer) from public, anon;
grant execute on function public.b_list_my_timeline(jsonb,integer) to authenticated;

create or replace function public.b_get_my_record(p_id uuid)
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object('id', r.id, 'patientId', r.patient_id, 'recordType', r.record_type,
    'recordSource', r.record_source, 'reviewStatus', r.review_status, 'visibility', r.visibility,
    'eventDate', r.event_date, 'title', r.title, 'provider', r.provider, 'status', r.status,
    'payload', r.payload, 'authorUserId', r.author_user_id, 'orgType', r.org_type,
    'orgId', r.org_id, 'episodeId', r.episode_id, 'bodyRegion', r.body_region,
    'currentVersion', r.current_version, 'createdAt', r.created_at)
  from public.b_medical_records r where r.id = p_id and r.patient_id = public.b_my_patient_id()
$$;
revoke all on function public.b_get_my_record(uuid) from public, anon;
grant execute on function public.b_get_my_record(uuid) to authenticated;

create or replace function public.b_set_my_record_visibility(p_id uuid, p_visibility text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := public.b_my_patient_id();
begin
  if p_visibility not in ('shared','private') then raise exception using errcode = '22023', message = 'INVALID_VISIBILITY'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  update public.b_medical_records set visibility = p_visibility, updated_at = now()
    where id = p_id and patient_id = v_patient and status = 'active';
  if not found then raise exception using errcode = '42501', message = 'RECORD_NOT_FOUND_OR_FORBIDDEN'; end if;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.record_visibility', 'medical_record', p_id, jsonb_build_object('visibility',p_visibility);
end;
$$;
revoke all on function public.b_set_my_record_visibility(uuid,text) from public, anon;
grant execute on function public.b_set_my_record_visibility(uuid,text) to authenticated;

create or replace function public.b_quarantine_my_record(p_id uuid, p_reason text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := public.b_my_patient_id();
begin
  if nullif(btrim(p_reason),'') is null then raise exception using errcode = '22023', message = 'REASON_REQUIRED'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  update public.b_medical_records set status = 'quarantined', updated_at = now()
    where id = p_id and patient_id = v_patient and status = 'active';
  if not found then raise exception using errcode = '42501', message = 'RECORD_NOT_FOUND_OR_FORBIDDEN'; end if;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.record_quarantine', 'medical_record', p_id, jsonb_build_object('reason',left(p_reason,500));
end;
$$;
revoke all on function public.b_quarantine_my_record(uuid,text) from public, anon;
grant execute on function public.b_quarantine_my_record(uuid,text) to authenticated;

create or replace function public.b_submit_my_correction_request(p_record_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := public.b_my_patient_id(); v_id uuid;
begin
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  insert into public.b_correction_requests(record_id, requested_by, payload)
    select r.id, auth.uid(), p_payload from public.b_medical_records r
      where r.id = p_record_id and r.patient_id = v_patient and r.status = 'active'
    returning id into v_id;
  if v_id is null then raise exception using errcode = '42501', message = 'RECORD_NOT_FOUND_OR_FORBIDDEN'; end if;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.correction_request', 'correction_request', v_id,
      jsonb_build_object('record_id',p_record_id);
  return jsonb_build_object('id',v_id,'status','pending');
end;
$$;
revoke all on function public.b_submit_my_correction_request(uuid,jsonb) from public, anon;
grant execute on function public.b_submit_my_correction_request(uuid,jsonb) to authenticated;

create or replace function public.b_get_my_attachment_path(p_attachment_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, public
as $$
  select a.object_path from public.b_record_attachments a
  left join public.b_medical_records r on r.id = a.record_id
  left join public.b_report_submissions s on s.id = a.submission_id
  where a.id = p_attachment_id
    and coalesce(r.patient_id, s.patient_id) = public.b_my_patient_id()
    and (r.status = 'active' or (s.status in ('pending_patient','accepted') and s.purge_completed_at is null))
$$;
revoke all on function public.b_get_my_attachment_path(uuid) from public, anon;
grant execute on function public.b_get_my_attachment_path(uuid) to authenticated;

create or replace function public.b_create_external_upload(
  p_patient_id uuid, p_user_id uuid, p_title text, p_lab_name text, p_description text, p_test_name text, p_test_date date,
  p_object_path text, p_file_mime text, p_file_bytes bigint, p_file_sha256 text
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_patient uuid := p_patient_id; v_id uuid;
  v_type text := case when lower(p_test_name) like '%x-ray%' or lower(p_test_name) like '%imaging%' then 'imaging' else 'lab' end;
begin
  if auth.role() <> 'service_role' then
    raise exception using errcode = '42501', message = 'TRUSTED_UPLOAD_HANDLER_REQUIRED';
  end if;
  if not exists(select 1 from public.patients p
      join public.profiles pr on pr.id=p.user_id and pr.account_status='active'
      join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient' and ra.status='active'
        and ra.context_type is null and ra.context_id is null
      where p.id=p_patient_id and p.user_id=p_user_id) then
    raise exception using errcode = '42501', message = 'PATIENT_UPLOAD_OWNER_MISMATCH';
  end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  if p_object_path not like v_patient::text || '/%' or position('..' in p_object_path) > 0
     or p_file_mime not in ('application/pdf','image/jpeg','image/png')
     or p_file_bytes not between 1 and 10485760 or p_file_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'INVALID_FILE_METADATA';
  end if;
  insert into public.b_medical_records(patient_id, record_type, record_source, visibility,
    event_date, title, provider, payload, author_user_id)
  values (v_patient, v_type, 'patient_uploaded', 'private_until_shared', p_test_date::timestamptz,
    left(coalesce(nullif(p_title,''),p_test_name),200), left(coalesce(p_lab_name,''),200),
    jsonb_build_object('testName',p_test_name,'description',left(coalesce(p_description,''),2000)), p_user_id)
  returning id into v_id;
  insert into public.b_record_attachments(record_id, object_path, file_mime, file_bytes, file_sha256)
    values (v_id, p_object_path, p_file_mime, p_file_bytes, p_file_sha256);
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.external_upload', 'medical_record', v_id,
      jsonb_build_object('actor_user_id',p_user_id);
  return jsonb_build_object('id',v_id);
end;
$$;
revoke all on function public.b_create_external_upload(uuid,uuid,text,text,text,text,date,text,text,bigint,text)
  from public, anon, authenticated;
grant execute on function public.b_create_external_upload(uuid,uuid,text,text,text,text,date,text,text,bigint,text)
  to service_role;

create or replace function public.b_decide_lab_submission(p_id uuid, p_decision text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_patient_id uuid;
  v_patient_user uuid;
  v_submission public.b_report_submissions%rowtype;
  v_record_id uuid;
  v_lab_user uuid;
  v_result jsonb;
begin
  if auth.uid() is null then raise exception using errcode = '28000', message = 'AUTH_REQUIRED'; end if;
  if p_decision not in ('accept','decline') then raise exception using errcode = '22023', message = 'INVALID_DECISION'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;

  select s.* into v_submission
  from public.b_report_submissions s
  join public.patients p on p.id = s.patient_id
  join public.profiles pr on pr.id = p.user_id and pr.account_status = 'active'
  join public.role_assignments patient_role on patient_role.user_id = p.user_id
    and patient_role.role = 'patient' and patient_role.status = 'active'
    and patient_role.context_type is null and patient_role.context_id is null
  where s.id = p_id and p.user_id = auth.uid()
  for update of s;
  if not found then raise exception using errcode = '42501', message = 'SUBMISSION_NOT_FOUND_OR_FORBIDDEN'; end if;
  if v_submission.status <> 'pending_patient' or v_submission.expires_at <= now() then
    raise exception using errcode = '55000', message = 'SUBMISSION_NOT_PENDING';
  end if;

  if p_decision = 'accept' then
    insert into public.b_medical_records
      (patient_id, record_type, record_source, review_status, visibility, event_date,
       title, provider, payload, author_user_id, org_type, org_id)
    values
      (v_submission.patient_id, v_submission.record_type, 'lab_submitted', null, 'private',
       v_submission.test_date::timestamptz, v_submission.test_name, '',
       jsonb_build_object('notes', coalesce(v_submission.notes, ''), 'submissionId', v_submission.id),
       auth.uid(), 'laboratory', v_submission.laboratory_id)
    returning id into v_record_id;
    update public.b_report_submissions set status = 'accepted', medical_record_id = v_record_id,
      decided_at = now(), decision_reason = null where id = p_id returning * into v_submission;
    update public.b_record_attachments set record_id = v_record_id, submission_id = null
      where submission_id = p_id;
  else
    update public.b_report_submissions set status = 'declined', decided_at = now(),
      decision_reason = left(coalesce(p_reason, ''), 500), purge_after = now() + interval '24 hours'
      where id = p_id returning * into v_submission;
  end if;

  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.report_' || p_decision, 'lab_submission', p_id,
      jsonb_build_object('status', v_submission.status, 'record_id', v_record_id);
  for v_lab_user in select ra.user_id from public.role_assignments ra
    join public.profiles pr on pr.id = ra.user_id and pr.account_status = 'active'
    join public.laboratories l on l.id = ra.context_id
      and l.account_status = 'active' and l.verification_status = 'approved'
    where ra.role = 'lab_staff' and ra.context_type = 'laboratory'
      and ra.context_id = v_submission.laboratory_id and ra.status = 'active'
    order by ra.user_id
  loop
    execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
      using v_lab_user, 'lab_report_decision',
        case when p_decision = 'accept' then 'Report accepted' else 'Report declined' end,
        case when p_decision = 'accept' then 'The patient accepted the submitted report.' else 'The patient declined the submitted report.' end,
        'lab_submission', p_id, 'b:decision:' || p_id::text;
  end loop;
  v_result := jsonb_build_object('id', v_submission.id, 'status', v_submission.status,
    'submittedAt', v_submission.submitted_at, 'purgeAfter', v_submission.purge_after);
  return v_result;
end;
$$;
revoke all on function public.b_decide_lab_submission(uuid,text,text) from public, anon;
grant execute on function public.b_decide_lab_submission(uuid,text,text) to authenticated;

create or replace function public.b_expire_lab_submissions()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_count integer;
  v_row record;
begin
  if auth.role() <> 'service_role' then raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;
  v_count := 0;
  for v_row in select s.id, s.patient_id, p.user_id
    from public.b_report_submissions s join public.patients p on p.id = s.patient_id
    where s.status = 'pending_patient' and s.expires_at <= now()
    order by s.expires_at for update of s skip locked
  loop
    update public.b_report_submissions set status = 'expired', decided_at = now(), purge_after = now()
      where id = v_row.id;
    execute 'select public.log_audit($1,$2,$3,$4)'
      using 'system.expire', 'lab_submission', v_row.id, '{}'::jsonb;
    execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
      using v_row.user_id, 'lab_report_expired', 'Report expired',
        'The pending report expired and will be removed from private storage.',
        'lab_submission', v_row.id, 'b:expired:' || v_row.id::text;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.b_expire_lab_submissions() from public, anon, authenticated;
grant execute on function public.b_expire_lab_submissions() to service_role;

create or replace function public.b_reports_due_for_purge()
returns table(id uuid, object_path text)
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.role() <> 'service_role' then raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED'; end if;
  return query select s.id, s.object_path from public.b_report_submissions s
    where s.status in ('declined','expired','cancelled','failed')
      and s.purge_after is not null and s.purge_after <= now() and s.purge_completed_at is null
    order by s.purge_after, s.id limit 100;
end;
$$;
revoke all on function public.b_reports_due_for_purge() from public, anon, authenticated;
grant execute on function public.b_reports_due_for_purge() to service_role;

create or replace function public.b_mark_report_purged(p_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.role() <> 'service_role' then raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;
  update public.b_report_submissions set purge_completed_at = now(), updated_at = now()
    where id = p_id and status in ('declined','expired','cancelled','failed')
      and purge_after <= now() and purge_completed_at is null;
  if not found then return; end if;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'system.report_purge', 'lab_submission', p_id, '{}'::jsonb;
end;
$$;
revoke all on function public.b_mark_report_purged(uuid) from public, anon, authenticated;
grant execute on function public.b_mark_report_purged(uuid) to service_role;
