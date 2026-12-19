-- A fresh password authorizes one private category on one existing shared emergency.
create table carelink_private.private_confirmations (
  session_id uuid primary key references public.access_sessions(id),
  category text not null check (category in ('consultation','diagnosis','prescription','lab','imaging','review')),
  expires_at timestamptz not null
);
alter table carelink_private.private_confirmations enable row level security;
revoke all on carelink_private.private_confirmations from public,anon,authenticated,service_role;

create function public.a_confirm_private(current_login uuid, fresh_login uuid, target uuid, category text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare actor uuid;
begin
  if $1=$2 then raise exception 'REAUTH_REQUIRED'; end if;
  update carelink_private.logins l set ended_at=clock_timestamp(),updated_at=clock_timestamp()
    where l.id=$2 and l.role='doctor' and l.ended_at is null
      and l.created_at>clock_timestamp()-interval '2 minutes'
      and exists(select from auth.sessions a where a.id=l.id and a.user_id=l.user_id)
    returning l.user_id into actor;
  if actor is null then raise exception 'REAUTH_REQUIRED'; end if;
  perform 1 from public.access_sessions s where s.id=$3 and s.login_id=$1 and s.doctor_user_id=actor
    and s.type='emergency' and s.scope='shared' and carelink_private.usable(s) for update;
  if not found then raise exception 'FORBIDDEN'; end if;
  insert into carelink_private.private_confirmations as c(session_id,category,expires_at)
    values($3,$4,clock_timestamp()+interval '2 minutes')
    on conflict(session_id) do update set category=excluded.category,expires_at=excluded.expires_at
      where c.expires_at<=clock_timestamp() or c.category=excluded.category;
  if not found then raise exception 'DUPLICATE_ACTIVE_REQUEST'; end if;
  perform public.log_audit('auth.reauthenticated','access_session',$3,'{}',actor,'doctor');
end $$;
revoke all on function public.a_confirm_private(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.a_confirm_private(uuid,uuid,uuid,text) to service_role;

-- Keep the original shared step internal and retain the three-argument catalog RPC.
alter function public.expand_emergency_access(uuid,text,text) set schema carelink_private;
revoke all on function carelink_private.expand_emergency_access(uuid,text,text)
  from public,anon,authenticated,service_role;
create function public.expand_emergency_access(session_id uuid, level text, reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.access_sessions;
  e public.emergency_access_logs;
  permitted text;
begin
  if $2 is distinct from 'private' then
    if $3 is null or length(btrim($3)) not between 20 and 1000 then raise exception 'VALIDATION_FAILED'; end if;
    return carelink_private.expand_emergency_access($1,$2,$3);
  end if;
  s := carelink_private.session_for_update($1);
  if s.type<>'emergency' or s.scope<>'shared' then raise exception 'INVALID_TRANSITION'; end if;
  delete from carelink_private.private_confirmations c where c.session_id=$1 and c.expires_at>clock_timestamp()
    returning c.category into permitted;
  if not found then raise exception 'REAUTH_REQUIRED'; end if;
  select * into strict e from public.emergency_access_logs a where a.session_id=$1 for update;
  if $3 is null or length(btrim($3)) not between 20 and 1000 or btrim($3) in (e.reason,e.shared_reason) then
    raise exception 'VALIDATION_FAILED';
  end if;
  update public.emergency_access_logs set private_reason=btrim($3),updated_at=clock_timestamp() where id=e.id;
  update public.access_sessions set scope='private',private_category=permitted,
    last_activity_at=clock_timestamp(),updated_at=clock_timestamp() where id=$1 returning * into s;
  perform public.log_audit('emergency.expand_private','emergency_event',e.id);
  return carelink_private.access_json(s);
end $$;

-- B must pass the stored record category and patient, never values supplied by a browser.
create function public.has_private_emergency_access(session_id uuid, patient_id uuid, category text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select from public.access_sessions s where s.id=$1 and s.patient_id=$2
    and s.doctor_user_id=auth.uid() and s.login_id=nullif(auth.jwt()->>'session_id','')::uuid
    and s.type='emergency' and s.scope='private' and s.private_category=$3
    and carelink_private.usable(s))
$$;
revoke all on function public.has_private_emergency_access(uuid,uuid,text) from public,anon,authenticated,service_role;

create function public.a_emergency_state(session_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp set timezone='UTC' as $$
declare
  l carelink_private.logins := carelink_private.require_login('doctor');
  s public.access_sessions;
  e public.emergency_access_logs;
begin
  select * into s from public.access_sessions a where a.id=$1 and a.type='emergency' and a.doctor_user_id=l.user_id;
  if not found then raise exception 'FORBIDDEN'; end if;
  select * into strict e from public.emergency_access_logs a where a.session_id=$1;
  if s.ended_at is not null then
    return jsonb_build_object('status','closed','sessionId',s.id,'eventId',e.id,
      'workplaceId',s.context_id,'maskedRef','Event …'||right(e.id::text,4),
      'noteStatus',case when e.outcome_at is not null then 'submitted'
        when s.ended_at+interval '24 hours'<=clock_timestamp() then 'overdue' else 'required' end,
      'noteDueAt',to_char(s.ended_at+interval '24 hours','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  end if;
  if s.login_id<>l.id or not carelink_private.usable(s) then raise exception 'ACCESS_EXPIRED'; end if;
  return jsonb_build_object('status','active','sessionId',s.id,'eventId',e.id,'level',s.scope,
    'privateCategory',s.private_category,'workplaceId',s.context_id,
    'expiresAt',to_char(least(s.expires_at,s.last_activity_at+interval '15 minutes',l.expires_at),
      'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
end $$;

create function public.a_submit_emergency_outcome(event_id uuid, note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('doctor');
  closed timestamptz;
begin
  if nullif(btrim($2),'') is null or length($2)>1000 then raise exception 'VALIDATION_FAILED'; end if;
  select s.ended_at into closed from public.emergency_access_logs e
    join public.access_sessions s on s.id=e.session_id where e.id=$1 and s.doctor_user_id=l.user_id
    and s.type='emergency' for update of e;
  if not found then raise exception 'FORBIDDEN'; end if;
  if closed is null then raise exception 'INVALID_TRANSITION'; end if;
  if closed+interval '24 hours'<=clock_timestamp() then raise exception 'ACCESS_EXPIRED'; end if;
  update public.emergency_access_logs set outcome_note=btrim($2),outcome_at=clock_timestamp(),
    updated_at=clock_timestamp() where id=$1 and outcome_at is null and outcome_note is null;
  if not found then raise exception 'INVALID_TRANSITION'; end if;
  perform public.log_audit('emergency.outcome_recorded','emergency_event',$1);
end $$;
revoke all on function public.expand_emergency_access(uuid,text,text),public.a_emergency_state(uuid),
  public.a_submit_emergency_outcome(uuid,text) from public,anon,service_role;
grant execute on function public.expand_emergency_access(uuid,text,text),public.a_emergency_state(uuid),
  public.a_submit_emergency_outcome(uuid,text) to authenticated;

create unique index a_one_emergency_deadline on public.security_flags(kind,entity_id)
  where kind in ('emergency_outcome_overdue','emergency_review_overdue');

-- Run the existing reaper first. Its return value still counts sessions ended.
alter function public.a_reap_sessions() set schema carelink_private;
revoke all on function carelink_private.a_reap_sessions() from public,anon,authenticated,service_role;
create function public.a_reap_sessions() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare total int := carelink_private.a_reap_sessions();
begin
  delete from carelink_private.private_confirmations where expires_at<=clock_timestamp();
  insert into public.security_flags(user_id,kind,entity_type,entity_id)
    select s.doctor_user_id,'emergency_outcome_overdue','emergency_event',e.id
      from public.emergency_access_logs e join public.access_sessions s on s.id=e.session_id
      where e.outcome_at is null and s.ended_at<=statement_timestamp()-interval '24 hours'
    union all
    select null::uuid,'emergency_review_overdue','emergency_event',e.id
      from public.emergency_access_logs e where e.status='awaiting_review'
        and e.created_at<=statement_timestamp()-interval '72 hours'
    on conflict do nothing;
  return total;
end $$;
revoke all on function public.a_reap_sessions() from public,anon,authenticated;
grant execute on function public.a_reap_sessions() to service_role;
