-- A's side of C's proposed booking integration. The C tables may arrive later.
-- Both bridges are private to trusted SQL routines despite their public schema names.
create function public.c_booking_context() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login();
  ctx jsonb := jsonb_build_object('role',l.role,'active',true);
  subject uuid;
begin
  case l.role
    when 'patient' then
      select id into subject from public.patients where user_id=l.user_id;
      if subject is null then raise exception 'FORBIDDEN'; end if;
      return ctx || jsonb_build_object('patientId',subject);
    when 'doctor' then
      select id into subject from public.doctors where user_id=l.user_id;
      if not public.has_doctor_privilege(subject,l.context_type,l.context_id) then
        raise exception 'NOT_VERIFIED';
      end if;
      return ctx || jsonb_build_object('doctorId',subject,'locationId',l.context_id);
    when 'hospital_admin' then return ctx || jsonb_build_object('hospitalId',l.context_id);
    else raise exception 'FORBIDDEN';
  end case;
end $$;

create index a_open_appointment on public.access_sessions(appointment_id)
  where appointment_id is not null and ended_at is null;

create function public.c_booking_event(action text, payload jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ctx jsonb := public.c_booking_context();
  booking record;
  closed uuid;
  recipient uuid;
begin
  if $1 in ('provider.search','appointment.slots_read','appointment.list_read') then
    perform public.log_audit($1,'booking',null);
    return;
  end if;
  if $1 in ('appointment.slot_create','appointment.slot_edit','appointment.slot_upsert','appointment.slot_delete') then
    perform public.log_audit($1,'appointment_slot',($2->>'slotId')::uuid);
    return;
  end if;
  select a.id,a.patient_id,a.doctor_id,a.location_id,a.status,p.user_id as patient_uid,d.user_id as doctor_uid
    into booking from public.appointments a
    join public.patients p on p.id=a.patient_id join public.doctors d on d.id=a.doctor_id
    where a.id=($2->>'appointmentId')::uuid for update of a;
  if not found or $1 is distinct from 'appointment.'||booking.status
    or $1 not in ('appointment.booked','appointment.cancelled','appointment.completed','appointment.no_show')
    then raise exception 'INVALID_TRANSITION'; end if;
  if not coalesce(case ctx->>'role'
    when 'patient' then ctx->>'patientId'=booking.patient_id::text and booking.status in ('booked','cancelled')
    when 'doctor' then ctx->>'doctorId'=booking.doctor_id::text and ctx->>'locationId'=booking.location_id::text
    when 'hospital_admin' then ctx->>'hospitalId'=booking.location_id::text and booking.status='cancelled'
    else false end,false) then raise exception 'FORBIDDEN'; end if;
  if booking.status<>'booked' then
    for closed in update public.access_sessions set ended_at=clock_timestamp(),updated_at=clock_timestamp()
      where appointment_id=booking.id and ended_at is null returning id loop
      perform public.log_audit('access.session_ended','access_session',closed,jsonb_build_object('appointmentId',booking.id));
    end loop;
  end if;
  perform public.log_audit($1,'appointment',booking.id);
  foreach recipient in array array[booking.patient_uid,booking.doctor_uid] loop
    perform public.notify(recipient,$1,'Appointment updated','Check your appointments for details.',
      'appointment',booking.id,$1||'.'||booking.id);
  end loop;
end $$;
revoke all on function public.c_booking_context(),public.c_booking_event(text,jsonb)
  from public,anon,authenticated,service_role;

-- Proposed F7 reference for an appointment is its booking UUID. Never accept a
-- caller-supplied patient ID as evidence. Derive patient and time from locked rows.
create function public.request_access(patient_ref text, type text, reason text, ctx jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.doctor_login();
  ref uuid;
  booking record;
  s public.access_sessions;
  opened timestamptz;
begin
  if $2 is distinct from 'appointment' or $4 is distinct from
    jsonb_build_object('type',l.context_type,'id',l.context_id) then raise exception 'FORBIDDEN'; end if;
  if nullif(btrim($3),'') is null or length($3)>1000 then raise exception 'VALIDATION_FAILED'; end if;
  begin
    ref := $1::uuid;
  exception when invalid_text_representation then raise exception 'VALIDATION_FAILED'; end;
  if to_regclass('public.appointments') is null or to_regclass('public.appointment_slots') is null then
    raise exception 'NO_ACTIVE_SESSION';
  end if;
  select a.patient_id,b.starts_at into booking from public.appointments a
    join public.appointment_slots b on b.id=a.slot_id and b.location_id=a.location_id and b.doctor_id=a.doctor_id
    join public.doctors d on d.id=a.doctor_id and d.user_id=l.user_id
    join public.patients p on p.id=a.patient_id and p.user_id<>l.user_id
    join public.profiles u on u.id=p.user_id and u.account_status='active'
    where a.id=ref and a.status='booked' and a.location_id=l.context_id and b.removed_at is null
    for share of a,b,u;
  if not found then raise exception 'NO_ACTIVE_SESSION'; end if;
  opened := clock_timestamp();
  if opened<booking.starts_at-interval '24 hours' or opened>=booking.starts_at+interval '24 hours'
    then raise exception 'ACCESS_EXPIRED'; end if;
  if exists(select from public.access_sessions x where x.login_id=l.id and x.appointment_id=ref
    and x.ended_at is null and carelink_private.usable(x)) then raise exception 'DUPLICATE_ACTIVE_REQUEST'; end if;
  insert into public.access_sessions(doctor_user_id,patient_id,login_id,appointment_id,type,context_type,
    context_id,scope,started_at,last_activity_at,expires_at)
    values(l.user_id,booking.patient_id,l.id,ref,'appointment',l.context_type,l.context_id,'shared',
      statement_timestamp(),opened,booking.starts_at+interval '24 hours') returning * into s;
  perform public.log_audit('access.session_opened','access_session',s.id,
    jsonb_build_object('type','appointment','appointmentId',ref));
  return carelink_private.access_json(s);
end $$;
revoke all on function public.request_access(text,text,text,jsonb) from public,anon,service_role;
grant execute on function public.request_access(text,text,text,jsonb) to authenticated;
