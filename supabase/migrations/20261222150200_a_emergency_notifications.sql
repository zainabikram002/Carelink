-- Exact emergency category checks and durable, tenant-scoped notification fanout.
begin;

create function carelink_private.a_emergency_category_allowed(
  p_session_id uuid,p_patient_id uuid,p_workplace_id uuid,p_category text
) returns boolean
language sql stable security definer set search_path=pg_catalog,public,carelink_private as $$
  select exists(
    select 1 from public.access_sessions s
    join public.emergency_access_logs e on e.session_id=s.id
    join carelink_private.logins l on l.id=s.login_id and l.user_id=s.doctor_user_id
    join public.profiles u on u.id=l.user_id and u.account_status='active'
    where s.id=p_session_id and s.patient_id=p_patient_id
      and s.context_type='hospital' and s.context_id=p_workplace_id
      and l.context_type='hospital' and l.context_id=p_workplace_id
      and l.role='doctor' and l.site='portal' and l.ended_at is null
      and carelink_private.usable(s) and carelink_private.allowed(l.user_id,l.site,l.role,l.context_type,l.context_id)
      and ((s.scope='shared' and p_category in ('consultation','diagnosis','prescription','lab','imaging','review'))
        or (s.scope='private' and e.private_reason is not null and p_category=s.private_category))
  )
$$;
revoke all on function carelink_private.a_emergency_category_allowed(uuid,uuid,uuid,text)
  from public,anon,authenticated,service_role;
comment on function carelink_private.a_emergency_category_allowed(uuid,uuid,uuid,text) is
  'B record policies call this with the row-derived patient and category. It binds the exact active emergency login, session and hospital.';

create function carelink_private.a_notify_emergency_hospital_admins() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,carelink_private as $$
declare s public.access_sessions; recipient uuid;
begin
  select * into s from public.access_sessions where id=new.session_id;
  if not found or s.type<>'emergency' or s.context_type<>'hospital' then return new; end if;
  for recipient in
    select distinct r.user_id from public.role_assignments r
    join public.profiles p on p.id=r.user_id and p.account_status='active'
    join public.hospitals h on h.id=r.context_id and h.account_status='active'
    where r.role='hospital_admin' and r.status='active'
      and r.context_type='hospital' and r.context_id=s.context_id
  loop
    perform public.notify(recipient,'emergency.opened','Emergency access opened',
      'An emergency access event requires authorized review.','emergency',new.id,
      'emergency.opened.'||new.id::text||'.'||recipient::text);
  end loop;
  return new;
end $$;
create trigger a_emergency_hospital_notifications after insert on public.emergency_access_logs
  for each row execute function carelink_private.a_notify_emergency_hospital_admins();
revoke all on function carelink_private.a_notify_emergency_hospital_admins() from public,anon,authenticated,service_role;

create function carelink_private.a_notify_booking_hospital_admins() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,carelink_private as $$
declare recipient uuid; action text;
begin
  if old.status is not distinct from new.status or new.status not in ('booked','cancelled','completed','no_show') then return new; end if;
  action:='appointment.'||new.status::text;
  for recipient in
    select distinct r.user_id from public.role_assignments r
    join public.profiles p on p.id=r.user_id and p.account_status='active'
    join public.hospitals h on h.id=r.context_id and h.account_status='active'
    where new.location_id is not null and r.role='hospital_admin' and r.status='active'
      and r.context_type='hospital' and r.context_id=new.location_id
  loop
    perform public.notify(recipient,action,'Hospital appointment updated',
      'An appointment at your hospital changed.','appointment',new.id,
      action||'.'||new.id::text||'.'||recipient::text);
  end loop;
  return new;
end $$;
create trigger a_booking_hospital_notifications after update of status on public.appointments
  for each row execute function carelink_private.a_notify_booking_hospital_admins();
revoke all on function carelink_private.a_notify_booking_hospital_admins() from public,anon,authenticated,service_role;

commit;
