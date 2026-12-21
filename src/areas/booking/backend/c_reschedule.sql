-- Module C P1. Apply after c_appointments.sql and the approved event bridge.
begin;
alter table public.appointments add column rescheduled_from_id uuid
  unique references public.appointments(id) check (rescheduled_from_id is distinct from id);

create function public.reschedule_appointment(id uuid, new_slot_id uuid) returns jsonb
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare a jsonb := public.c_actor(); old public.appointments; replacement public.appointments;
        source public.appointment_slots; target public.appointment_slots;
begin
  select * into old from public.appointments t where t.id=$1;
  if not found or not public.c_scope(a,old.patient_id,old.doctor_id,old.location_id) then raise exception 'FORBIDDEN'; end if;
  if $2 is null then raise exception 'VALIDATION_FAILED'; end if;
  -- All slot mutations take slot locks first, with stable ordering for two-slot swaps.
  perform s.id from public.appointment_slots s where s.id in (old.slot_id,$2) order by s.id for update;
  select * into old from public.appointments t where t.id=$1 for update;
  a := public.c_actor();
  if not found or not public.c_scope(a,old.patient_id,old.doctor_id,old.location_id) then raise exception 'FORBIDDEN'; end if;
  if old.status<>'booked' then raise exception 'INVALID_TRANSITION'; end if;
  if $2=old.slot_id then raise exception 'VALIDATION_FAILED'; end if;
  select * into source from public.appointment_slots s where s.id=old.slot_id;
  select * into target from public.appointment_slots s where s.id=$2 and s.removed_at is null;
  if not found then raise exception 'SLOT_TAKEN'; end if;
  if target.doctor_id<>old.doctor_id or target.location_id<>old.location_id then raise exception 'VALIDATION_FAILED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(old.patient_id::text||':'||old.doctor_id::text,0));
  a := public.c_actor();
  if not public.c_scope(a,old.patient_id,old.doctor_id,old.location_id) then raise exception 'FORBIDDEN'; end if;
  if source.starts_at<=clock_timestamp() or target.starts_at<=clock_timestamp()
     or (a->>'role'='patient' and source.starts_at-clock_timestamp()<interval '2 hours') then raise exception 'VALIDATION_FAILED'; end if;
  if public.c_provider(old.doctor_id,old.location_id) is null then raise exception 'NOT_VERIFIED'; end if;
  if exists(select 1 from public.appointments t where t.slot_id=$2 and t.status<>'cancelled') then raise exception 'SLOT_TAKEN'; end if;
  -- Same patient/provider: the future appointment cap is unchanged.
  -- Keep the original row and time immutable; the old access route can be closed.
  update public.appointments t set status='cancelled',cancellation_reason='Rescheduled',updated_at=clock_timestamp() where t.id=$1;
  begin
    insert into public.appointments(slot_id,patient_id,doctor_id,location_id,visit_type,purpose,rescheduled_from_id)
    values($2,old.patient_id,old.doctor_id,old.location_id,old.visit_type,old.purpose,old.id) returning * into replacement;
  exception when unique_violation then raise exception 'SLOT_TAKEN'; end;
  -- Both existing bridge events and both mutations commit or roll back together.
  perform public.c_booking_event('appointment.cancelled',jsonb_build_object('appointmentId',old.id,'patientId',old.patient_id,'doctorId',old.doctor_id,'locationId',old.location_id,'actorRole',a->>'role','rescheduledTo',replacement.id));
  perform public.c_booking_event('appointment.booked',jsonb_build_object('appointmentId',replacement.id,'patientId',old.patient_id,'doctorId',old.doctor_id,'locationId',old.location_id,'actorRole',a->>'role','rescheduledFrom',old.id));
  return public.c_appointment_json(replacement,a);
end $$;
revoke all on function public.reschedule_appointment(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reschedule_appointment(uuid,uuid) to authenticated;
commit;
