-- Phase 0 / Module A. Supabase Postgres 15, before all timestamped module migrations.
-- No grants to application users until the owning module adds tested access paths.
create type public.user_role as enum ('patient','doctor','lab_staff','hospital_admin','main_admin');
create type public.account_status as enum ('active','suspended','inactive');
create type public.verification_status as enum ('pending','approved','rejected','info_requested');
create type public.request_status as enum
  ('pending','info_requested','approved','rejected','suspended','withdrawn','ended');
create type public.context_type as enum ('hospital','clinic','laboratory');
create type public.access_type as enum ('appointment','lookup','emergency');
create type public.emergency_review as enum ('awaiting_review','reviewed_ok','flagged');

create table public.profiles (
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null check (btrim(full_name) <> ''),
  email text not null,
  phone text unique,
  account_status public.account_status not null default 'active'
);
create unique index profiles_email_ci on public.profiles (lower(email));

create table public.patients (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null unique references public.profiles(id),
  carelink_id text not null unique,
  identity_hash bytea not null unique check (octet_length(identity_hash) = 32)
);

create table public.doctors (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null unique references public.profiles(id),
  registration_number text not null unique
);

create table public.hospitals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null,
  verification_status public.verification_status not null default 'pending',
  account_status public.account_status not null default 'inactive'
);

create table public.laboratories (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null,
  verification_status public.verification_status not null default 'pending',
  account_status public.account_status not null default 'inactive'
);

-- D owns writes and transition checks on applications, locations and affiliations.
create table public.private_clinic_applications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  doctor_id uuid not null references public.doctors(id),
  payload jsonb not null,
  status public.request_status not null default 'pending',
  reviewer_id uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text,
  unique (id, doctor_id)
);

create table public.clinic_locations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  doctor_id uuid not null references public.doctors(id),
  application_id uuid not null unique,
  name text not null,
  verification_status public.verification_status not null default 'pending',
  account_status public.account_status not null default 'inactive',
  foreign key (application_id, doctor_id)
    references public.private_clinic_applications(id, doctor_id)
);

create table public.role_assignments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null references public.profiles(id),
  role public.user_role not null,
  status public.account_status not null default 'inactive',
  context_type public.context_type,
  context_id uuid,
  -- Preserve the common context_id while checking its tenant FK, including on deletion.
  hospital_id uuid generated always as
    (case when context_type = 'hospital' then context_id end) stored references public.hospitals(id),
  laboratory_id uuid generated always as
    (case when context_type = 'laboratory' then context_id end) stored references public.laboratories(id),
  clinic_id uuid generated always as
    (case when context_type = 'clinic' then context_id end) stored references public.clinic_locations(id),
  check ((context_type is null) = (context_id is null)),
  check (case role
    when 'hospital_admin' then context_type is not distinct from 'hospital'
    when 'lab_staff' then context_type is not distinct from 'laboratory'
    when 'doctor' then context_type is null or context_type in ('hospital','clinic')
    else context_type is null
  end),
  unique nulls not distinct (user_id, role, context_type, context_id)
);

create table public.doctor_verifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  doctor_id uuid not null unique references public.doctors(id),
  status public.verification_status not null default 'pending',
  licence_path text not null,
  degree_path text not null,
  reviewer_id uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text
);

create table public.org_verifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  hospital_id uuid unique references public.hospitals(id),
  laboratory_id uuid unique references public.laboratories(id),
  status public.verification_status not null default 'pending',
  document_path text not null,
  reviewer_id uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text,
  check (num_nonnulls(hospital_id, laboratory_id) = 1)
);

create table public.doctor_hospital_affiliations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  doctor_id uuid not null references public.doctors(id),
  hospital_id uuid not null references public.hospitals(id),
  initiated_by uuid not null references public.profiles(id),
  info jsonb not null default '{}',
  status public.request_status not null default 'pending',
  reviewer_id uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text
);
create unique index one_open_affiliation
  on public.doctor_hospital_affiliations (doctor_id, hospital_id)
  where status in ('pending','info_requested','approved','suspended');

create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  doctor_user_id uuid not null references public.doctors(user_id),
  patient_id uuid not null references public.patients(id),
  type public.access_type not null check (type <> 'emergency'),
  context_type public.context_type not null check (context_type in ('hospital','clinic')),
  context_id uuid not null,
  reason text not null,
  status public.request_status not null default 'pending',
  reviewer_id uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text
);

create table public.access_sessions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  doctor_user_id uuid not null references public.doctors(user_id),
  patient_id uuid not null references public.patients(id),
  request_id uuid unique references public.access_requests(id),
  appointment_id uuid, -- C adds the FK once appointments exists.
  type public.access_type not null,
  context_type public.context_type not null check (context_type in ('hospital','clinic')),
  context_id uuid not null,
  scope text not null check (scope in ('summary','shared','private')),
  private_category text,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz,
  check ((type = 'appointment') = (appointment_id is not null)),
  check (type = 'emergency' or scope = 'shared'),
  check (scope <> 'private' or nullif(btrim(private_category), '') is not null),
  check (expires_at > started_at),
  check (ended_at is null or ended_at >= started_at),
  check (type <> 'emergency' or expires_at <= started_at + interval '2 hours'),
  check (type <> 'lookup' or expires_at <= started_at + interval '24 hours')
);
create index open_access_by_doctor on public.access_sessions (doctor_user_id, patient_id, expires_at)
  where ended_at is null;

create table public.emergency_access_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  session_id uuid not null unique references public.access_sessions(id),
  category text not null check (category in ('unconscious','critical_trauma','cannot_communicate','other')),
  reason text not null check (length(btrim(reason)) >= 20),
  acknowledged_at timestamptz not null,
  shared_reason text,
  private_reason text,
  outcome_note text,
  outcome_at timestamptz,
  status public.emergency_review not null default 'awaiting_review',
  reviewer_id uuid references public.profiles(id),
  reviewed_at timestamptz,
  note text
);

create table public.health_card_tokens (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  patient_id uuid not null references public.patients(id),
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  revoked_at timestamptz
);
create unique index one_current_card on public.health_card_tokens (patient_id) where revoked_at is null;

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  chain_position bigint generated always as identity unique,
  actor_user_id uuid references public.profiles(id),
  actor_role public.user_role,
  action text not null check (action ~ '^[a-z_]+[.][a-z_]+$'),
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}',
  prev_hash bytea not null check (octet_length(prev_hash) = 32),
  row_hash bytea not null unique check (octet_length(row_hash) = 32)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null references public.profiles(id),
  type text not null,
  title text not null,
  body text not null,
  entity_type text not null,
  entity_id uuid,
  idempotency_key text not null,
  read_at timestamptz,
  unique (user_id, idempotency_key)
);
create index notifications_inbox on public.notifications (user_id, created_at desc);

create table public.security_flags (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid references public.profiles(id),
  kind text not null,
  entity_type text,
  entity_id uuid,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id)
);

create table public.investigation_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  entity_type text not null,
  entity_id uuid not null,
  author_user_id uuid not null references public.profiles(id),
  note text not null check (btrim(note) <> '')
);

create table public.platform_settings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  key text not null unique,
  value jsonb not null,
  updated_by uuid references public.profiles(id)
);

create table public.auth_attempts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  subject_hash bytea not null check (octet_length(subject_hash) = 32),
  user_id uuid references public.profiles(id),
  kind text not null,
  succeeded boolean not null,
  ip_hash bytea
);
create index recent_attempts on public.auth_attempts (subject_hash, kind, created_at desc);

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id uuid not null references public.profiles(id),
  type text not null,
  version text not null,
  unique (user_id, type, version)
);

-- Revoke Supabase default grants on these tables only. No permissive placeholder policies.
do $$
declare
  target text;
begin
  foreach target in array array[
    'profiles', 'patients', 'doctors', 'hospitals',
    'laboratories', 'private_clinic_applications', 'clinic_locations', 'role_assignments',
    'doctor_verifications', 'org_verifications', 'doctor_hospital_affiliations', 'access_requests',
    'access_sessions', 'emergency_access_logs', 'health_card_tokens', 'audit_logs',
    'notifications', 'security_flags', 'investigation_notes', 'platform_settings',
    'auth_attempts', 'consents'
  ] loop
    execute format('alter table public.%I enable row level security', target);
    execute format('revoke all on table public.%I from public, anon, authenticated', target);
  end loop;
end $$;

revoke update, delete, truncate on public.audit_logs from public, anon, authenticated, service_role;
