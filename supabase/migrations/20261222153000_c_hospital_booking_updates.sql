-- Phase 3.9C: durable metadata-only hospital booking updates.
-- Separate from the user-wide inbox. Both delivery and every read are
-- hospital-scoped; never give the browser appointment or patient identifiers.
begin;
create table carelink_private.c_hospital_booking_updates (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id),
  recipient_user_id uuid not null references public.profiles(id),
  appointment_id uuid not null references public.appointments(id),
  event_type text not null check (event_type in ('booked','cancelled','completed','no_show')),
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  unique (recipient_user_id,appointment_id,event_type)
);
alter table carelink_private.c_hospital_booking_updates enable row level security;
revoke all on carelink_private.c_hospital_booking_updates from public,anon,authenticated,service_role;
create index c_hospital_booking_inbox on carelink_private.c_hospital_booking_updates
  (recipient_user_id,hospital_id,created_at desc,id desc);

create function carelink_private.c_deliver_hospital_booking_update()
returns trigger language plpgsql security definer
set search_path=pg_catalog,public,carelink_private,pg_temp as $$
begin
  if tg_op='INSERT' then
    if new.status<>'booked' then return new; end if;
  elsif old.status is not distinct from new.status then return new;
  end if;
  -- A booking location is canonical, not supplied by notification callers.
  -- Explicitly exclude clinic locations, including an ambiguous UUID.
  if not exists(select 1 from public.hospitals h where h.id=new.location_id
        and h.verification_status='approved' and h.account_status='active')
     or exists(select 1 from public.clinic_locations c where c.id=new.location_id)
     then return new; end if;
  insert into carelink_private.c_hospital_booking_updates(hospital_id,recipient_user_id,appointment_id,event_type)
  select new.location_id,r.user_id,new.id,new.status
    from public.role_assignments r
   where r.role='hospital_admin' and r.context_type='hospital' and r.context_id=new.location_id
     and r.status='active'
     and carelink_private.allowed(r.user_id,'admin','hospital_admin','hospital',new.location_id)
  on conflict (recipient_user_id,appointment_id,event_type) do nothing;
  return new;
end $$;
revoke all on function carelink_private.c_deliver_hospital_booking_update() from public,anon,authenticated,service_role;
create trigger c_deliver_hospital_booking_update
after insert or update of status on public.appointments
for each row execute function carelink_private.c_deliver_hospital_booking_update();

create function public.c_list_hospital_booking_updates(p_before uuid default null)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private,pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('hospital_admin');
  cursor_time timestamptz;
  data jsonb;
  more boolean;
begin
  if l.site<>'admin' or l.context_type is distinct from 'hospital' or l.context_id is null
    then raise exception 'FORBIDDEN'; end if;
  if p_before is not null then
    select created_at into cursor_time from carelink_private.c_hospital_booking_updates
      where id=p_before and recipient_user_id=l.user_id and hospital_id=l.context_id;
    if not found then raise exception 'FORBIDDEN'; end if;
  end if;
  with page as (
    select id,event_type,created_at,read_at
    from carelink_private.c_hospital_booking_updates
    where recipient_user_id=l.user_id and hospital_id=l.context_id
      and (p_before is null or (created_at,id)<(cursor_time,p_before))
    order by created_at desc,id desc limit 101
  ), visible as (select * from page order by created_at desc,id desc limit 100)
  select coalesce((select jsonb_agg(jsonb_build_object('id',id,'type',event_type,
    'createdAt',created_at,'read',read_at is not null) order by created_at desc,id desc) from visible),'[]'::jsonb),
    (select count(*)>100 from page)
  into data,more;
  return jsonb_build_object('hospitalId',l.context_id,'updates',data,'hasMore',more);
end $$;

create function public.c_mark_hospital_booking_update_read(p_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,public,carelink_private,pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login('hospital_admin');
begin
  if l.site<>'admin' or l.context_type is distinct from 'hospital' or l.context_id is null or p_id is null
    then raise exception 'FORBIDDEN'; end if;
  update carelink_private.c_hospital_booking_updates
    set read_at=clock_timestamp()
    where id=p_id and recipient_user_id=l.user_id and hospital_id=l.context_id and read_at is null;
  if found then
    perform public.log_audit('hospital.booking_update_read','booking_update',p_id);
    return true;
  end if;
  if not exists(select 1 from carelink_private.c_hospital_booking_updates
    where id=p_id and recipient_user_id=l.user_id and hospital_id=l.context_id)
    then raise exception 'FORBIDDEN'; end if;
  return true;
end $$;
revoke all on function public.c_list_hospital_booking_updates(uuid),public.c_mark_hospital_booking_update_read(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.c_list_hospital_booking_updates(uuid),public.c_mark_hospital_booking_update_read(uuid)
  to authenticated;
commit;
