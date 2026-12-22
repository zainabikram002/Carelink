-- Same pagination and acknowledgement semantics as C's booking feed.
-- Separate private rows, no public notifications, no backfill, default off.
begin;
create table carelink_private.a_emergency_delivery_gate (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
insert into carelink_private.a_emergency_delivery_gate default values;
create table carelink_private.a_hospital_emergency_updates (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id),
  recipient_user_id uuid not null references public.profiles(id),
  event_id uuid not null references public.emergency_access_logs(id),
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  unique(hospital_id,recipient_user_id,event_id)
);
alter table carelink_private.a_emergency_delivery_gate enable row level security;
alter table carelink_private.a_hospital_emergency_updates enable row level security;
revoke all on carelink_private.a_emergency_delivery_gate,carelink_private.a_hospital_emergency_updates
  from public,anon,authenticated,service_role;
create index a_hospital_emergency_inbox on carelink_private.a_hospital_emergency_updates
  (recipient_user_id,hospital_id,created_at desc,id desc);

create function carelink_private.a_deliver_hospital_emergency_update()
returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if not exists(select from carelink_private.a_emergency_delivery_gate where enabled)
    then return new; end if;
  insert into carelink_private.a_hospital_emergency_updates(hospital_id,recipient_user_id,event_id)
    select s.context_id,r.user_id,new.id from public.access_sessions s
      join public.hospitals h on h.id=s.context_id and h.account_status='active'
        and h.verification_status='approved'
      join public.role_assignments r on r.context_type='hospital' and r.context_id=h.id
        and r.role='hospital_admin' and r.status='active' and r.user_id<>s.doctor_user_id
    where s.id=new.session_id and s.type='emergency' and s.context_type='hospital'
      and carelink_private.usable(s)
      and carelink_private.allowed(r.user_id,'admin','hospital_admin','hospital',h.id)
    on conflict(hospital_id,recipient_user_id,event_id) do nothing;
  return new;
end $$;
revoke all on function carelink_private.a_deliver_hospital_emergency_update()
  from public,anon,authenticated,service_role;
create trigger a_deliver_hospital_emergency_update after insert on public.emergency_access_logs
  for each row execute function carelink_private.a_deliver_hospital_emergency_update();

create function public.a_list_hospital_emergency_updates(p_before uuid default null)
returns jsonb language plpgsql stable security definer set timezone='UTC'
set search_path=pg_catalog,public,carelink_private,pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('hospital_admin');
  cursor_time timestamptz;
  data jsonb;
  more boolean;
begin
  if not exists(select from carelink_private.a_emergency_delivery_gate where enabled)
     or l.site<>'admin' or l.context_type is distinct from 'hospital' or l.context_id is null
    then raise exception 'FORBIDDEN'; end if;
  if p_before is not null then
    select created_at into cursor_time from carelink_private.a_hospital_emergency_updates
      where id=p_before and recipient_user_id=l.user_id and hospital_id=l.context_id;
    if not found then raise exception 'FORBIDDEN'; end if;
  end if;
  with page as (
    select id,'emergency.open'::text as event_type,created_at,read_at
    from carelink_private.a_hospital_emergency_updates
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

create function public.a_mark_hospital_emergency_update_read(p_id uuid)
returns boolean language plpgsql security definer set timezone='UTC'
set search_path=pg_catalog,public,carelink_private,pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login('hospital_admin');
begin
  if not exists(select from carelink_private.a_emergency_delivery_gate where enabled)
     or l.site<>'admin' or l.context_type is distinct from 'hospital' or l.context_id is null or p_id is null
    then raise exception 'FORBIDDEN'; end if;
  update carelink_private.a_hospital_emergency_updates
    set read_at=clock_timestamp()
    where id=p_id and recipient_user_id=l.user_id and hospital_id=l.context_id and read_at is null;
  if found then
    perform public.log_audit('hospital.emergency_update_read','emergency_update',p_id);
    return true;
  end if;
  if not exists(select 1 from carelink_private.a_hospital_emergency_updates
    where id=p_id and recipient_user_id=l.user_id and hospital_id=l.context_id)
    then raise exception 'FORBIDDEN'; end if;
  return true;
end $$;
revoke all on function public.a_list_hospital_emergency_updates(uuid),public.a_mark_hospital_emergency_update_read(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.a_list_hospital_emergency_updates(uuid),public.a_mark_hospital_emergency_update_read(uuid)
  to authenticated;
commit;
