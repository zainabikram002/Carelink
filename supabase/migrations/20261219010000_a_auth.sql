-- Only a successful server-side password exchange can bind an Auth session to a site.
create schema carelink_private;
revoke all on schema carelink_private from public, anon, authenticated, service_role;

create table carelink_private.logins (
  id uuid primary key,
  user_id uuid not null references public.profiles(id),
  site text not null check (site in ('portal', 'admin')),
  role public.user_role not null,
  context_type public.context_type,
  context_id uuid,
  expires_at timestamptz not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((context_type is null) = (context_id is null)),
  check ((site = 'admin') = (role in ('hospital_admin','main_admin')))
);
alter table carelink_private.logins enable row level security;
create index a_user_logins on carelink_private.logins (user_id) where ended_at is null;
alter table public.auth_attempts
  add column login_site text check (login_site in ('portal','admin')),
  add column requested_role public.user_role,
  add column locked_until timestamptz;
alter table public.access_sessions add column login_id uuid references carelink_private.logins(id);
create index a_linked_access on public.access_sessions(login_id) where ended_at is null;

-- Serialize appends before allocating the identity. Include every persisted column except
-- the two hashes in a stable UTC representation.
revoke all on public.audit_logs from service_role;
create function carelink_private.audit_hash(entry public.audit_logs) returns bytea
language sql stable set search_path = public, pg_temp set timezone = 'UTC' as $$
  select sha256(entry.prev_hash ||
    convert_to((to_jsonb(entry) - 'row_hash' - 'prev_hash')::text, 'UTF8'))
$$;

create function carelink_private.hash_append() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.prev_hash := coalesce(
    (select row_hash from public.audit_logs order by chain_position desc limit 1),
    decode(repeat('00',32),'hex'));
  new.row_hash := carelink_private.audit_hash(new);
  return new;
end $$;
create trigger a_chain before insert on public.audit_logs
for each row execute function carelink_private.hash_append();

create function public.log_audit(
  action text, entity_type text, entity_id uuid, metadata jsonb default '{}',
  actor uuid default auth.uid(), acting_role public.user_role default null
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform pg_advisory_xact_lock(420261001);
  insert into public.audit_logs(actor_user_id,actor_role,action,entity_type,entity_id,metadata)
    values (actor, coalesce(acting_role, (select l.role from carelink_private.logins l
      where l.id = nullif(auth.jwt()->>'session_id','')::uuid and l.user_id = actor)),
      $1,$2,$3,$4);
end $$;
revoke all on function public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)
  from public, anon, authenticated, service_role;

create function public.has_doctor_privilege(doctor_id uuid, ctx_type public.context_type, ctx_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.doctors d
    join public.profiles p on p.id = d.user_id and p.account_status = 'active'
    join public.doctor_verifications v on v.doctor_id = d.id and v.status = 'approved'
    where d.id = $1
      and exists (select 1 from public.role_assignments r where r.user_id = d.user_id
        and r.role = 'doctor' and r.status = 'active'
        and (r.context_id is null or (r.context_type = $2 and r.context_id = $3)))
      and (case $2
        when 'hospital' then exists (
          select 1 from public.doctor_hospital_affiliations a
          join public.hospitals h on h.id = a.hospital_id
          where a.doctor_id = d.id and h.id = $3 and a.status = 'approved'
            and h.verification_status = 'approved' and h.account_status = 'active')
        when 'clinic' then exists (
          select 1 from public.clinic_locations c
          join public.private_clinic_applications a on a.id = c.application_id
          where c.doctor_id = d.id and c.id = $3 and a.status = 'approved'
            and c.verification_status = 'approved' and c.account_status = 'active')
        else false end)
  )
$$;
revoke all on function public.has_doctor_privilege(uuid,public.context_type,uuid)
  from public, anon, authenticated, service_role;

-- Unscoped doctor sign-in allows onboarding only. Workplace access requires a fresh
-- licence and affiliation check even when a session already exists.
create function carelink_private.assignments(uid uuid, website text)
returns setof public.role_assignments language sql stable set search_path = public, pg_temp as $$
  select r.* from public.role_assignments r
  join public.profiles p on p.id = r.user_id and p.account_status = 'active'
  where r.user_id = uid and r.status = 'active'
    and ((website = 'admin' and r.role in ('hospital_admin','main_admin')) or
         (website = 'portal' and r.role in ('doctor','patient','lab_staff')))
    and case r.role
      when 'hospital_admin' then exists (select 1 from public.hospitals h
        where h.id = r.context_id and h.verification_status = 'approved' and h.account_status = 'active')
      when 'lab_staff' then exists (select 1 from public.laboratories l
        where l.id = r.context_id and l.verification_status = 'approved' and l.account_status = 'active')
      when 'doctor' then exists (select 1 from public.doctors d where d.user_id = uid and
        (r.context_id is null or public.has_doctor_privilege(d.id, r.context_type, r.context_id)))
      else true end
$$;

create function carelink_private.allowed(uid uuid, website text, wanted public.user_role,
  kind public.context_type, target uuid) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select exists (select 1 from carelink_private.assignments(uid,website) r where r.role = wanted
    and ((r.context_type is not distinct from kind and r.context_id is not distinct from target)
      or (wanted = 'doctor' and r.context_id is null and exists
        (select 1 from public.doctors d where d.user_id = uid and
          public.has_doctor_privilege(d.id, kind, target)))))
$$;

create function carelink_private.active_login() returns carelink_private.logins
language sql stable security definer set search_path = public, pg_temp as $$
  select l from carelink_private.logins l
  join auth.sessions s on s.id = l.id and s.user_id = l.user_id
  where l.id = nullif(auth.jwt()->>'session_id','')::uuid and l.user_id = auth.uid()
    and l.ended_at is null and l.expires_at > statement_timestamp()
    and carelink_private.allowed(l.user_id,l.site,l.role,l.context_type,l.context_id)
$$;

create function carelink_private.require_login(expected public.user_role default null)
returns carelink_private.logins language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.active_login();
begin
  if l.id is null then raise exception 'UNAUTHENTICATED'; end if;
  if expected is not null and l.role <> expected then raise exception 'FORBIDDEN'; end if;
  return l;
end $$;

create function carelink_private.actor_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select (carelink_private.active_login()).user_id
$$;

create function carelink_private.idle_limit(wanted public.user_role) returns interval
language sql immutable set search_path = public, pg_temp as $$
  select case when wanted = 'patient' then interval '30 minutes' else interval '15 minutes' end
$$;

create function carelink_private.context_json(uid uuid, wanted public.user_role,
  kind public.context_type, target uuid) returns jsonb
language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object('userId',uid,'role',wanted,'accountStatus','active',
    'ctxType',kind,'ctxId',target)
$$;

create function carelink_private.session_json(l carelink_private.logins) returns jsonb
language sql stable set search_path = public, pg_temp set timezone = 'UTC' as $$
  select jsonb_build_object(
    'active',carelink_private.context_json(l.user_id,l.role,l.context_type,l.context_id),
    'roles',(select jsonb_agg(distinct a.role) from carelink_private.assignments(l.user_id,l.site) a),
    'expiresAt',to_char(l.expires_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
$$;

-- Reserve the attempt before contacting Auth. Concurrent requests share a five-slot
-- budget. Edge failures cannot roll back the recorded failure by raising a SQL error.
create function public.a_begin_login(email text, website text, wanted public.user_role)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  subject bytea := sha256(convert_to(lower(btrim(email)), 'UTF8'));
  attempt uuid;
  last_ok timestamptz;
begin
  if website is null or website not in ('admin','portal') or wanted is null or
     (website = 'admin') <> (wanted in ('main_admin','hospital_admin')) or
     subject is null or length(email) not between 3 and 320 then
    return jsonb_build_object('code','UNAUTHENTICATED');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(encode(subject,'hex'), 107));
  select coalesce(max(created_at),'-infinity') into last_ok from public.auth_attempts
    where subject_hash = subject and kind = 'login' and succeeded;
  if exists (select 1 from public.auth_attempts where subject_hash = subject and locked_until > clock_timestamp())
    or (select count(*) from public.auth_attempts where subject_hash = subject and not succeeded
      and created_at > last_ok and ((kind = 'login' and created_at > clock_timestamp() - interval '15 minutes')
        or (kind = 'login_pending' and created_at > clock_timestamp() - interval '2 minutes'))) >= 5 then
    return jsonb_build_object('code','RATE_LIMITED');
  end if;
  insert into public.auth_attempts(subject_hash,kind,succeeded,login_site,requested_role,created_at)
    values (subject,'login_pending',false,website,wanted,clock_timestamp()) returning id into attempt;
  return jsonb_build_object('attempt',attempt);
end $$;

create function public.a_finish_login(attempt uuid, principal uuid, auth_session uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.auth_attempts;
  p public.profiles;
  r public.role_assignments;
  rejection text;
  failures int;
begin
  select * into t from public.auth_attempts where id = attempt and kind = 'login_pending'
    and created_at > clock_timestamp() - interval '2 minutes' for update;
  if not found then return jsonb_build_object('code','UNAUTHENTICATED'); end if;
  perform pg_advisory_xact_lock(hashtextextended(encode(t.subject_hash,'hex'),107));
  select pr.* into p from public.profiles pr join auth.sessions s on s.user_id = pr.id
    where s.id = auth_session and pr.id = principal
      and sha256(convert_to(lower(btrim(pr.email)),'UTF8')) = t.subject_hash for share of pr;
  if p.id is null then
    rejection := 'UNAUTHENTICATED';
  elsif p.account_status <> 'active' then
    rejection := 'ACCOUNT_SUSPENDED';
  else
    select * into r from carelink_private.assignments(p.id,t.login_site) a where a.role = t.requested_role
      order by a.context_id nulls first, a.id limit 1;
    if not found then rejection := 'UNAUTHENTICATED'; end if;
  end if;
  update public.auth_attempts set user_id = p.id, kind = 'login', succeeded = rejection is null,
    updated_at = clock_timestamp() where id = t.id;
  if rejection is not null then
    select count(*) into failures from public.auth_attempts a where a.subject_hash = t.subject_hash
      and a.kind = 'login' and not a.succeeded and a.created_at > clock_timestamp() - interval '15 minutes'
      and a.created_at > coalesce((select max(b.created_at) from public.auth_attempts b
        where b.subject_hash = t.subject_hash and b.kind = 'login' and b.succeeded),'-infinity');
    if failures >= 5 then
      update public.auth_attempts set locked_until = clock_timestamp() + interval '15 minutes' where id = t.id;
    end if;
    perform public.log_audit('auth.login_blocked','auth_attempt',t.id,
      jsonb_build_object('code',rejection),p.id,null);
    return jsonb_build_object('code',rejection);
  end if;
  insert into carelink_private.logins(id,user_id,site,role,context_type,context_id,expires_at)
    values (auth_session,p.id,t.login_site,r.role,r.context_type,r.context_id,
      clock_timestamp() + carelink_private.idle_limit(r.role));
  perform public.log_audit('auth.login','profile',p.id,jsonb_build_object('site',t.login_site),p.id,r.role);
  return jsonb_build_object('ok',true);
end $$;

revoke all on function public.a_begin_login(text,text,public.user_role),
  public.a_finish_login(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.a_begin_login(text,text,public.user_role),
  public.a_finish_login(uuid,uuid,uuid) to service_role;

create function public.a_session_state(website text, refresh_idle boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login();
begin
  if website is distinct from l.site then raise exception 'FORBIDDEN'; end if;
  if refresh_idle then
    update carelink_private.logins set expires_at = clock_timestamp() + carelink_private.idle_limit(role),
      updated_at = clock_timestamp() where id = l.id and ended_at is null and expires_at > clock_timestamp()
      returning * into l;
    if not found then raise exception 'ACCESS_EXPIRED'; end if;
  end if;
  return carelink_private.session_json(l);
end $$;

create function public.resolve_active_role(role public.user_role) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login();
  r public.role_assignments;
begin
  select * into r from carelink_private.assignments(l.user_id,l.site) a where a.role = $1
    order by a.context_id nulls first, a.id limit 1;
  if not found then raise exception 'FORBIDDEN'; end if;
  return carelink_private.context_json(l.user_id,r.role,r.context_type,r.context_id);
end $$;

create function carelink_private.close_access(login uuid) returns void
language plpgsql set search_path = public, pg_temp as $$
declare s public.access_sessions;
begin
  for s in update public.access_sessions set ended_at = clock_timestamp(), updated_at = clock_timestamp()
    where login_id = login and ended_at is null returning *
  loop
    perform public.log_audit('access.session_ended','access_session',s.id,'{}',s.doctor_user_id,'doctor');
  end loop;
end $$;

create function public.switch_role_context(role public.user_role, ctx_type public.context_type, ctx_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login();
begin
  if not carelink_private.allowed(l.user_id,l.site,$1,$2,$3) then raise exception 'FORBIDDEN'; end if;
  update carelink_private.logins set role = $1, context_type = $2, context_id = $3,
    updated_at = clock_timestamp(), expires_at = clock_timestamp() + carelink_private.idle_limit($1)
    where id = l.id and ended_at is null and expires_at > clock_timestamp();
  if not found then raise exception 'ACCESS_EXPIRED'; end if;
  perform carelink_private.close_access(l.id);
  perform public.log_audit('auth.role_switched','profile',l.user_id,jsonb_build_object('context',ctx_id));
  return carelink_private.context_json(l.user_id,$1,$2,$3);
end $$;

create function public.a_end_login() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins;
begin
  update carelink_private.logins set ended_at = clock_timestamp(),updated_at = clock_timestamp()
    where id = nullif(auth.jwt()->>'session_id','')::uuid and user_id = auth.uid()
      and ended_at is null returning * into l;
  if found then
    perform carelink_private.close_access(l.id);
    perform public.log_audit('auth.logout','profile',l.user_id);
  end if;
end $$;

create function public.verify_audit_chain("from" timestamptz, "to" timestamptz) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('main_admin');
  previous bytea := decode(repeat('00',32),'hex');
  entry public.audit_logs;
  broken uuid;
begin
  if $1 > $2 then raise exception 'VALIDATION_FAILED'; end if;
  perform pg_advisory_xact_lock(420261001);
  for entry in select * from public.audit_logs order by chain_position loop
    if ($1 is null or entry.created_at >= $1) and ($2 is null or entry.created_at <= $2)
       and (entry.prev_hash <> previous or entry.row_hash <> carelink_private.audit_hash(entry)) then
      broken := entry.id;
      exit;
    end if;
    previous := entry.row_hash;
  end loop;
  perform public.log_audit('audit.verified','profile',l.user_id,jsonb_build_object('intact',broken is null));
  return jsonb_strip_nulls(jsonb_build_object('intact',broken is null,'firstBrokenId',broken));
end $$;

create function public.notify(user_id uuid, type text, title text, body text, entity_type text,
  entity_id uuid, idempotency_key text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if nullif(btrim($7),'') is null then raise exception 'VALIDATION_FAILED'; end if;
  insert into public.notifications(user_id,type,title,body,entity_type,entity_id,idempotency_key)
    values ($1,$2,$3,$4,$5,$6,$7) on conflict on constraint notifications_user_id_idempotency_key_key do nothing;
end $$;
revoke all on function public.notify(uuid,text,text,text,text,uuid,text)
  from public, anon, authenticated, service_role;

create function public.mark_notification_read(id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login();
begin
  update public.notifications n set read_at = coalesce(n.read_at,now()),updated_at = now()
    where n.id = $1 and n.user_id = l.user_id;
  if not found then raise exception 'FORBIDDEN'; end if;
  perform public.log_audit('notification.read','notification',$1);
end $$;
create function public.mark_all_notifications_read() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login();
begin
  update public.notifications set read_at = now(),updated_at = now()
    where user_id = l.user_id and read_at is null;
  perform public.log_audit('notification.read_all','profile',l.user_id);
end $$;
create function public.record_consent(user_id uuid, type text, version text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login();
  consent_id uuid;
begin
  if $1 is distinct from l.user_id then raise exception 'FORBIDDEN'; end if;
  if $2 is null or $2 not in ('terms','privacy','emergency','lab_submission')
    or nullif(btrim($3),'') is null or length($3)>64 then raise exception 'VALIDATION_FAILED'; end if;
  insert into public.consents(user_id,type,version) values ($1,$2,$3)
    on conflict do nothing returning id into consent_id;
  if found then
    perform public.log_audit('consent.recorded','consent',consent_id);
  else
    select c.id into consent_id from public.consents c where c.user_id = $1 and c.type = $2 and c.version = $3;
  end if;
  return jsonb_build_object('id',consent_id);
end $$;

revoke all on all functions in schema carelink_private from public, anon, authenticated, service_role;
grant execute on function carelink_private.actor_id() to authenticated;
grant select (id,type,title,body,entity_type,entity_id,created_at,read_at) on public.notifications to authenticated;
create policy a_own_inbox on public.notifications for select to authenticated
  using (user_id = (select carelink_private.actor_id()));
grant select (id,full_name,email,phone,account_status) on public.profiles to authenticated;
create policy a_own_profile on public.profiles for select to authenticated
  using (id = (select carelink_private.actor_id()));
grant select (id,type,version,created_at) on public.consents to authenticated;
create policy a_own_consents on public.consents for select to authenticated
  using (user_id = (select carelink_private.actor_id()));

do $$
declare op regprocedure;
begin
  foreach op in array array[
    'public.a_session_state(text,boolean)'::regprocedure,
    'public.a_end_login()'::regprocedure,
    'public.resolve_active_role(public.user_role)'::regprocedure,
    'public.switch_role_context(public.user_role,public.context_type,uuid)'::regprocedure,
    'public.verify_audit_chain(timestamptz,timestamptz)'::regprocedure,
    'public.mark_notification_read(uuid)'::regprocedure,
    'public.mark_all_notifications_read()'::regprocedure,
    'public.record_consent(uuid,text,text)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, service_role',op);
    execute format('grant execute on function %s to authenticated',op);
  end loop;
  if exists (select 1 from pg_publication where pubname='supabase_realtime' and not puballtables)
    and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
      and schemaname='public' and tablename='notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;
