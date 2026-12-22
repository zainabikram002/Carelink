-- PROPOSED C migration. Not in supabase/migrations yet.
-- Apply ONLY after shared core and bridge functions have been reviewed.
-- See INTEGRATION.md. Missing integrations abort the whole transaction.
begin;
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
commit;
