-- A manual reference shares the QR expiry, context-switch cleanup and
-- one-use consumption path. It cannot be substituted for an access grant.
begin;
alter table carelink_private.scans alter column card_id drop not null,
  add column confirmed_patient uuid references public.patients(id),
  add constraint a_one_scan_source check(num_nonnulls(card_id,confirmed_patient)=1),
  add unique(login_id,confirmed_patient);
create table carelink_private.a_match_failures (
  doctor_id uuid not null references public.profiles(id),
  failed_at timestamptz not null default clock_timestamp()
);
create index a_match_window on carelink_private.a_match_failures(doctor_id,failed_at);
alter table carelink_private.a_match_failures enable row level security;
revoke all on carelink_private.a_match_failures from public,anon,authenticated,service_role;

create function public.a_match_emergency_identity(p_carelink_id text,p_confirmed_phone text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  l carelink_private.logins:=carelink_private.doctor_login();
  failures int;
  subject uuid;
  ref uuid;
begin
  if l.site<>'portal' or l.context_type is distinct from 'hospital' then raise exception 'FORBIDDEN'; end if;
  perform pg_advisory_xact_lock(hashtextextended(l.user_id::text,391553));
  delete from carelink_private.a_match_failures where doctor_id=l.user_id
    and failed_at<=clock_timestamp()-interval '1 hour';
  select count(*) into failures from carelink_private.a_match_failures where doctor_id=l.user_id;
  if failures>=5 then return '{"code":"RATE_LIMITED"}'; end if;
  select p.id into subject from public.patients p
    join public.profiles u on u.id=p.user_id and u.account_status='active'
    join auth.users a on a.id=u.id and a.deleted_at is null and a.phone_confirmed_at is not null
    where p.user_id<>l.user_id and p.carelink_id=upper(btrim(p_carelink_id))
      and p_confirmed_phone ~ '^\+[1-9][0-9]{7,14}$'
      and u.phone=p_confirmed_phone and a.phone=u.phone for share of u,a;
  if not found then
    insert into carelink_private.a_match_failures(doctor_id) values(l.user_id);
    if failures=4 then
      insert into public.security_flags(user_id,kind,entity_type,entity_id)
        values(l.user_id,'emergency_identity_limit','profile',l.user_id);
    end if;
    perform public.log_audit('emergency.match_failed','profile',l.user_id);
    -- Returning a denial keeps the failure counter and audit committed.
    return '{"code":"IDENTITY_MISMATCH"}';
  end if;
  insert into carelink_private.scans(login_id,confirmed_patient,context_type,context_id)
    values(l.id,subject,l.context_type,l.context_id)
    on conflict(login_id,confirmed_patient) do update set id=excluded.id,expires_at=excluded.expires_at,
      context_type=excluded.context_type,context_id=excluded.context_id returning id into ref;
  perform public.log_audit('emergency.identity_confirmed','patient',subject);
  return jsonb_build_object('patientRef',ref,'maskedRef','Match ...'||right(ref::text,4));
end $$;
revoke all on function public.a_match_emergency_identity(text,text) from public,anon,service_role;
grant execute on function public.a_match_emergency_identity(text,text) to authenticated;

create or replace function public.a_open_emergency(payload jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.doctor_login();
  subject public.patients;
  s public.access_sessions;
  declaration text := btrim(payload->>'reason');
  event_id uuid;
  recipient uuid;
  opened timestamptz := statement_timestamp();
begin
  if (payload->'acknowledged'='true'::jsonb
    and payload->>'category' in ('unconscious','critical_trauma','cannot_communicate','other')
    and jsonb_typeof(payload->'reason')='string' and length(declaration)>=20
    and payload->'ctx' = jsonb_build_object('id',l.context_id,'type',l.context_type))
    is not true then raise exception 'VALIDATION_FAILED'; end if;
  -- Serialize across devices, including the fourth-use flag.
  perform pg_advisory_xact_lock(hashtextextended(l.user_id::text,108));
  select p.* into subject from carelink_private.scans x
    join public.health_card_tokens t on t.id=x.card_id and t.revoked_at is null
    join public.patients p on p.id=t.patient_id and p.user_id<>l.user_id
    join public.profiles u on u.id=p.user_id and u.account_status='active'
    where x.id::text=payload->>'patientRef' and x.login_id=l.id and x.expires_at>clock_timestamp()
      and x.context_id=l.context_id and x.context_type=l.context_type for share of t,u;
  if not found then
    select p.* into subject from carelink_private.scans x
      join public.patients p on p.id=x.confirmed_patient and p.user_id<>l.user_id
      join public.profiles u on u.id=p.user_id and u.account_status='active'
      where x.id::text=payload->>'patientRef' and x.login_id=l.id and x.expires_at>clock_timestamp()
        and x.context_id=l.context_id and x.context_type=l.context_type for share of u;
    if not found then raise exception 'IDENTITY_MISMATCH'; end if;
  end if;
  delete from carelink_private.scans where id::text=payload->>'patientRef' and login_id=l.id;
  if exists(select 1 from public.access_sessions a where a.login_id=l.id and a.patient_id=subject.id
    and a.type='emergency' and carelink_private.usable(a)) then raise exception 'DUPLICATE_ACTIVE_REQUEST'; end if;
  insert into public.access_sessions(doctor_user_id,patient_id,login_id,type,context_type,context_id,
    scope,started_at,last_activity_at,expires_at)
    values(l.user_id,subject.id,l.id,'emergency',l.context_type,l.context_id,'summary',
      opened,opened,opened+interval '2 hours') returning * into s;
  insert into public.emergency_access_logs(session_id,category,reason,acknowledged_at)
    values(s.id,payload->>'category',declaration,opened) returning id into event_id;
  if (select count(*) from public.access_sessions a where a.doctor_user_id=l.user_id
      and a.type='emergency' and a.started_at>opened-interval '24 hours') > 3 then
    insert into public.security_flags(user_id,kind,entity_type,entity_id)
      values(l.user_id,'emergency_frequency','emergency_event',event_id);
  end if;
  perform public.notify(subject.user_id,'emergency.open','Emergency access started',
    'A doctor opened your emergency summary. See Activity for details.',
    'access_session',s.id,'emergency.open.'||s.id);
  for recipient in select distinct r.user_id from public.role_assignments r
    join public.profiles u on u.id=r.user_id and u.account_status='active'
    where r.role='main_admin' and r.status='active' and r.user_id<>l.user_id
  loop
    perform public.notify(recipient,'emergency.open','Emergency review needed',
      'An emergency access event is awaiting review.','emergency_event',event_id,'emergency.open.'||s.id);
  end loop;
  perform public.log_audit('access.session_opened','access_session',s.id,jsonb_build_object('type','emergency'));
  perform public.log_audit('emergency.open','emergency_event',event_id,jsonb_build_object('sessionId',s.id));
  return carelink_private.access_json(s);
end $$;

-- Return only a binding for a usable emergency on this login. Closed
-- receipts are metadata-only and still require the same doctor and workplace.
create function public.a_recover_emergency(p_session_id uuid) returns jsonb
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare l carelink_private.logins:=carelink_private.doctor_login();
  s public.access_sessions;
  state jsonb;
begin
  select * into s from public.access_sessions x where x.id=p_session_id
    and x.doctor_user_id=l.user_id and x.type='emergency'
    and x.context_type=l.context_type and x.context_id=l.context_id for share;
  if not found then raise exception 'FORBIDDEN'; end if;
  state:=public.a_emergency_state(s.id);
  if state->>'status'='closed' then return state; end if;
  return state||jsonb_build_object('patientRef',s.patient_id);
end $$;
revoke all on function public.a_recover_emergency(uuid) from public,anon,service_role;
grant execute on function public.a_recover_emergency(uuid) to authenticated;
commit;
