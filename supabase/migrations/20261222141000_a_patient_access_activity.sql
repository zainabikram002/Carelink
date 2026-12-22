-- Phase 3.8A proposal; rehearse after the reviewed Phase 3.7 inputs.
-- Patient-owned metadata only. No client-selected patient, role, or session.
begin;
create index a_patient_access_history on public.access_sessions(patient_id,started_at desc,id);
create index a_record_read_audit_session on public.audit_logs
  ((metadata->>'sessionId'),actor_user_id,entity_id)
  where action='patient.record_read' and entity_type='record' and actor_role='doctor';

create function public.a_get_my_access_activity() returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,pg_temp set timezone='UTC'
as $activity$
declare
  l carelink_private.logins := carelink_private.require_login('patient');
  patient uuid;
  activity jsonb;
begin
  if l.site <> 'portal' or l.context_type is not null or l.context_id is not null then
    raise exception 'FORBIDDEN';
  end if;
  select p.id into patient from public.patients p where p.user_id=l.user_id;
  if patient is null then raise exception 'FORBIDDEN'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,
    'doctor',d.full_name,
    'organization',coalesce(h.name,c.name,'Former workplace'),
    'type',s.type,
    'startedAt',s.started_at,
    -- Use actual closure, when known, or the effective authorization deadline.
    -- If access is already invalid without a persisted cutoff, the observation
    -- time is an upper bound until the session reaper records closure.
    'endedAt',case when carelink_private.usable(s) then null
      else greatest(s.started_at,least(s.ended_at,s.expires_at,
        s.last_activity_at+interval '15 minutes',dl.ended_at,dl.expires_at,statement_timestamp())) end,
    -- Count distinct successful, session-bound detail reads. Chart lists,
    -- polling, summary previews and URL issuance do not prove a record opened.
    'openedCount',(select count(distinct a.entity_id) from public.audit_logs a
      where a.action='patient.record_read' and a.entity_type='record' and a.actor_role='doctor'
        and a.actor_user_id=s.doctor_user_id and a.metadata->>'sessionId'=s.id::text
        and a.metadata->>'workplaceId'=s.context_id::text
        and a.created_at>=s.started_at and a.created_at<=s.expires_at)
    ) order by s.started_at desc,s.id),'[]'::jsonb) into activity
  from public.access_sessions s
  join public.profiles d on d.id=s.doctor_user_id
  left join carelink_private.logins dl on dl.id=s.login_id
  left join public.hospitals h on s.context_type='hospital' and h.id=s.context_id
  left join public.clinic_locations c on s.context_type='clinic' and c.id=s.context_id
  where s.patient_id=patient and s.started_at<=statement_timestamp();
  return activity;
end;
$activity$;
revoke all on function public.a_get_my_access_activity() from public,anon,authenticated,service_role;
grant execute on function public.a_get_my_access_activity() to authenticated;
commit;
