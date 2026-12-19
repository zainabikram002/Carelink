-- Clinical access is always bound to one approved workplace, doctor and login.
create function carelink_private.doctor_login() returns carelink_private.logins
language plpgsql set search_path = public, pg_temp as $$
declare l carelink_private.logins;
begin
  perform 1 from carelink_private.logins where id = nullif(auth.jwt()->>'session_id','')::uuid
    and user_id = auth.uid() for update;
  l := carelink_private.require_login('doctor');
  if l.context_id is null then raise exception 'NOT_VERIFIED'; end if;
  return l;
end $$;

create function carelink_private.usable(s public.access_sessions) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select s.ended_at is null and s.expires_at > statement_timestamp()
    and s.last_activity_at > statement_timestamp() - interval '15 minutes'
    and s.started_at <= statement_timestamp()
    and exists (
      select 1 from carelink_private.logins l
      join auth.sessions a on a.id=l.id and a.user_id=l.user_id
      join public.patients p on p.id=s.patient_id and p.user_id<>l.user_id
      join public.profiles u on u.id=p.user_id and u.account_status='active'
      where l.id=s.login_id and l.user_id=s.doctor_user_id and l.role='doctor'
        and l.context_type=s.context_type and l.context_id=s.context_id and l.ended_at is null
        and l.expires_at > statement_timestamp()
        and carelink_private.allowed(l.user_id,l.site,l.role,l.context_type,l.context_id))
$$;

-- For use inside owner-controlled B/C read RPCs. No general private-content grant.
create function public.has_active_access(doctor_user_id uuid, patient_id uuid, scope text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists(select 1 from public.access_sessions s where s.doctor_user_id=$1 and s.patient_id=$2
    and s.doctor_user_id=auth.uid() and s.login_id=nullif(auth.jwt()->>'session_id','')::uuid
    and s.ended_at is null and carelink_private.usable(s)
    and (($3='summary' and s.type='emergency') or ($3='shared' and s.scope in ('shared','private'))))
$$;
revoke all on function public.has_active_access(uuid,uuid,text) from public, anon, authenticated, service_role;

create function carelink_private.session_for_update(sid uuid) returns public.access_sessions
language plpgsql set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.doctor_login();
  s public.access_sessions;
begin
  select * into s from public.access_sessions where id=sid and login_id=l.id for update;
  if not found then raise exception 'NO_ACTIVE_SESSION'; end if;
  if not carelink_private.usable(s) or s.expires_at <= clock_timestamp()
    or s.last_activity_at <= clock_timestamp() - interval '15 minutes' then
    raise exception 'ACCESS_EXPIRED';
  end if;
  return s;
end $$;

create function carelink_private.access_json(s public.access_sessions) returns jsonb
language sql stable set search_path = public, pg_temp set timezone = 'UTC' as $$
  select jsonb_build_object('id',s.id,'patientId',s.patient_id,'doctorUserId',s.doctor_user_id,
    'type',s.type,'scope',s.scope,'ctx',jsonb_build_object('type',s.context_type,'id',s.context_id),
    'expiresAt',to_char(s.expires_at,'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
$$;

create function public.touch_session(session_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.access_sessions := carelink_private.session_for_update($1);
begin
  update public.access_sessions set last_activity_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=s.id;
end $$;

create function public.end_access_session(session_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.access_sessions := carelink_private.session_for_update($1);
begin
  update public.access_sessions set ended_at=clock_timestamp(),updated_at=clock_timestamp() where id=s.id;
  perform public.log_audit('access.session_ended','access_session',s.id);
end $$;

-- A reference dies on use, timeout, context change, card rotation or revocation.
create table carelink_private.scans (
  id uuid primary key default gen_random_uuid(),
  login_id uuid not null references carelink_private.logins(id),
  card_id uuid not null references public.health_card_tokens(id),
  context_type public.context_type not null,
  context_id uuid not null,
  expires_at timestamptz not null default (clock_timestamp() + interval '5 minutes'),
  unique (login_id, card_id)
);
alter table carelink_private.scans enable row level security;
create function carelink_private.discard_scans() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  delete from carelink_private.scans where login_id=new.id;
  return new;
end $$;
create trigger a_discard_scans after update of role,context_type,context_id,ended_at on carelink_private.logins
  for each row execute function carelink_private.discard_scans();

create function public.issue_health_card_token(patient_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('patient');
  secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text,'-','');
  card uuid;
begin
  perform 1 from public.patients p where p.id=$1 and p.user_id=l.user_id for update;
  if not found then raise exception 'FORBIDDEN'; end if;
  update public.health_card_tokens t set revoked_at=clock_timestamp(),updated_at=clock_timestamp()
    where t.patient_id=$1 and t.revoked_at is null returning t.id into card;
  if found then perform public.log_audit('card.revoked','health_card_token',card); end if;
  insert into public.health_card_tokens(patient_id,token_hash)
    values ($1,sha256(convert_to(secret,'UTF8'))) returning id into card;
  perform public.log_audit('card.issued','health_card_token',card);
  return jsonb_build_object('id',card,'token',secret);
end $$;

create function public.revoke_health_card_token(id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login('patient');
begin
  update public.health_card_tokens t set revoked_at=clock_timestamp(),updated_at=clock_timestamp()
    from public.patients p where t.id=$1 and p.id=t.patient_id and p.user_id=l.user_id and t.revoked_at is null;
  if not found then raise exception 'FORBIDDEN'; end if;
  perform public.log_audit('card.revoked','health_card_token',$1);
end $$;

create function public.resolve_health_card_token(token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins := carelink_private.doctor_login();
  card uuid;
  ref uuid;
begin
  select t.id into card from public.health_card_tokens t
    join public.patients p on p.id=t.patient_id and p.user_id<>l.user_id
    join public.profiles u on u.id=p.user_id and u.account_status='active'
    where length($1)=64 and t.token_hash=sha256(convert_to($1,'UTF8')) and t.revoked_at is null for share of t;
  if not found then raise exception 'IDENTITY_MISMATCH'; end if;
  insert into carelink_private.scans(login_id,card_id,context_type,context_id)
    values(l.id,card,l.context_type,l.context_id)
    on conflict(login_id,card_id) do update set id=excluded.id, expires_at=excluded.expires_at,
      context_type=excluded.context_type,context_id=excluded.context_id returning id into ref;
  perform public.log_audit('card.resolved','health_card_token',card);
  return jsonb_build_object('patientRef',ref);
end $$;

create function public.a_open_emergency(payload jsonb) returns jsonb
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
  if not found then raise exception 'IDENTITY_MISMATCH'; end if;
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

create function public.expand_emergency_access(session_id uuid, level text, reason text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s public.access_sessions := carelink_private.session_for_update($1);
  e public.emergency_access_logs;
begin
  if s.type<>'emergency' then raise exception 'FORBIDDEN'; end if;
  -- The proposed three-parameter contract cannot prove a private category and re-authentication.
  if $2='private' then raise exception 'REAUTH_REQUIRED'; end if;
  if $2 is distinct from 'shared' or s.scope<>'summary' then raise exception 'INVALID_TRANSITION'; end if;
  select * into strict e from public.emergency_access_logs a where a.session_id=$1 for update;
  if nullif(btrim($3),'') is null or btrim($3)=e.reason then raise exception 'VALIDATION_FAILED'; end if;
  update public.emergency_access_logs set shared_reason=btrim($3),updated_at=clock_timestamp() where id=e.id;
  update public.access_sessions set scope='shared',last_activity_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=s.id returning * into s;
  perform public.log_audit('emergency.expand_shared','emergency_event',e.id);
  return carelink_private.access_json(s);
end $$;

create function public.review_emergency_event(id uuid, outcome public.emergency_review, note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('main_admin');
  doctor uuid;
begin
  if $2 is null or $2='awaiting_review' or ($2='flagged' and nullif(btrim($3),'') is null) then
    raise exception 'VALIDATION_FAILED';
  end if;
  update public.emergency_access_logs e set status=$2,reviewer_id=l.user_id,reviewed_at=clock_timestamp(),
    updated_at=clock_timestamp(),note=btrim($3) from public.access_sessions s
    where e.id=$1 and s.id=e.session_id and e.status='awaiting_review'
      and s.doctor_user_id<>l.user_id returning s.doctor_user_id into doctor;
  if not found then raise exception 'INVALID_TRANSITION'; end if;
  if $2='flagged' then
    insert into public.security_flags(user_id,kind,entity_type,entity_id)
      values(doctor,'emergency_review','emergency_event',$1);
  end if;
  perform public.log_audit('emergency.reviewed','emergency_event',$1,jsonb_build_object('outcome',$2));
end $$;

-- The reaper records closure. Authorization independently enforces deadlines on each request.
create function public.a_reap_sessions() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.access_sessions;
  total int := 0;
begin
  delete from carelink_private.scans where expires_at<=clock_timestamp();
  for s in update public.access_sessions a set ended_at=least(clock_timestamp(),a.expires_at,
        a.last_activity_at+interval '15 minutes'),updated_at=clock_timestamp()
      where a.ended_at is null and not carelink_private.usable(a) returning a.*
  loop
    perform public.log_audit('access.session_ended','access_session',s.id,
      '{"automatic":true}',null,null);
    total := total+1;
  end loop;
  return total;
end $$;
revoke all on function public.a_reap_sessions() from public, anon, authenticated;
grant execute on function public.a_reap_sessions() to service_role;

revoke all on function carelink_private.doctor_login(), carelink_private.usable(public.access_sessions),
  carelink_private.session_for_update(uuid),carelink_private.access_json(public.access_sessions),
  carelink_private.discard_scans() from public, anon, authenticated, service_role;
do $$
declare op regprocedure;
begin
  foreach op in array array[
    'public.touch_session(uuid)'::regprocedure,
    'public.end_access_session(uuid)'::regprocedure,
    'public.issue_health_card_token(uuid)'::regprocedure,
    'public.revoke_health_card_token(uuid)'::regprocedure,
    'public.resolve_health_card_token(text)'::regprocedure,
    'public.a_open_emergency(jsonb)'::regprocedure,
    'public.expand_emergency_access(uuid,text,text)'::regprocedure,
    'public.review_emergency_event(uuid,public.emergency_review,text)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, service_role',op);
    execute format('grant execute on function %s to authenticated',op);
  end loop;
end $$;
