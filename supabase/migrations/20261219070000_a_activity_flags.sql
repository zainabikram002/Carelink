-- P0 activity flags. The existing emergency opener and reaper cover the fourth
-- emergency and missing outcomes. These checks run when the other events occur.
create unique index a_open_activity_flag on public.security_flags(user_id,kind)
  where resolved_at is null and kind in ('patient_volume','lab_match_failures','login_ip_count');
create index a_recent_patient_visits on public.access_sessions(doctor_user_id,started_at,patient_id);
create index a_recent_lab_failures on public.auth_attempts(user_id,created_at)
  where kind='lab_identity' and not succeeded;

-- Keep only a per-account fingerprint in CareLink. Never use caller-provided
-- forwarding headers as a source of login IPs.
create table carelink_private.ip_secret (
  singleton boolean primary key default true check(singleton),
  salt uuid not null default gen_random_uuid()
);
alter table carelink_private.ip_secret enable row level security;
revoke all on carelink_private.ip_secret from public,anon,authenticated,service_role;
insert into carelink_private.ip_secret default values;
alter table carelink_private.logins add column ip_hash bytea;
create index a_recent_login_ips on carelink_private.logins(user_id,created_at) where ip_hash is not null;

create function carelink_private.capture_login_ip() returns trigger
language plpgsql set search_path=public,pg_temp as $$
declare address text;
begin
  -- Auth deployments without an IP field must not invent an address.
  select nullif(to_jsonb(s)->>'ip','') into address from auth.sessions s
    where s.id=new.id and s.user_id=new.user_id;
  if address is not null then
    select sha256(uuid_send(salt)||uuid_send(new.user_id)||convert_to(host(address::inet),'UTF8'))
      into new.ip_hash from carelink_private.ip_secret;
  end if;
  return new;
end $$;
create trigger a_capture_login_ip before insert on carelink_private.logins
  for each row execute function carelink_private.capture_login_ip();

create function carelink_private.flag_activity() returns trigger
language plpgsql set search_path=public,pg_temp as $$
declare
  subject uuid;
  rule text := tg_argv[0];
  since_time timestamptz;
  triggered boolean;
  flag uuid;
begin
  if rule='patient_volume' then subject := new.doctor_user_id;
  else subject := new.user_id; end if;
  -- Serialize concurrent events for a subject before counting the committed rows.
  perform pg_advisory_xact_lock(hashtextextended(subject::text||rule,109));
  since_time := clock_timestamp()-interval '1 hour';
  case rule
    when 'patient_volume' then
      select count(distinct patient_id)>=10 into triggered from public.access_sessions
        where doctor_user_id=subject and started_at>since_time and started_at<=clock_timestamp();
    when 'lab_match_failures' then
      select count(*)>=5 into triggered from public.auth_attempts
        where user_id=subject and kind='lab_identity' and not succeeded
          and created_at>since_time and created_at<=clock_timestamp();
    when 'login_ip_count' then
      select count(distinct ip_hash)>3 into triggered from carelink_private.logins
        where user_id=subject and ip_hash is not null and created_at>since_time and created_at<=clock_timestamp();
  end case;
  if triggered then
    insert into public.security_flags(user_id,kind,entity_type,entity_id)
      values(subject,rule,'profile',subject) on conflict do nothing returning id into flag;
    if found then
      perform public.log_audit('security.flagged','security_flag',flag,jsonb_build_object('kind',rule),null,null);
    end if;
  end if;
  return new;
end $$;
create trigger a_check_visits after insert on public.access_sessions
  for each row execute function carelink_private.flag_activity('patient_volume');
create trigger a_check_lab after insert on public.auth_attempts
  for each row when (new.kind='lab_identity' and not new.succeeded and new.user_id is not null)
  execute function carelink_private.flag_activity('lab_match_failures');
create trigger a_check_ips after insert on carelink_private.logins
  for each row when (new.ip_hash is not null)
  execute function carelink_private.flag_activity('login_ip_count');

-- B calls this after a failed server-side match. Return the failure envelope
-- to the client without raising an exception that would roll back the attempt.
create function carelink_private.record_lab_mismatch() returns void
language plpgsql set search_path=public,pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login('lab_staff');
begin
  insert into public.auth_attempts(user_id,subject_hash,kind,succeeded,created_at)
    values(l.user_id,sha256(uuid_send(l.user_id)),'lab_identity',false,clock_timestamp());
end $$;
revoke all on function carelink_private.capture_login_ip(),carelink_private.flag_activity(),
  carelink_private.record_lab_mismatch() from public,anon,authenticated,service_role;
