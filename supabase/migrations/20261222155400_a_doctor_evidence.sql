-- Review only. No current doctor policy is provisioned by this migration.
begin;
create table carelink_private.a_doctor_policy (
  version text primary key check(length(btrim(version)) between 1 and 64),
  content_sha256 bytea not null check(octet_length(content_sha256)=32),
  is_current boolean not null
);
create unique index a_current_doctor_policy on carelink_private.a_doctor_policy(is_current) where is_current;
create table carelink_private.a_evidence_attempts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  login_id uuid not null,
  revision text not null references carelink_private.a_doctor_policy(version),
  paths text[] not null check(cardinality(paths)=3),
  created_at timestamptz not null default clock_timestamp(),
  enrollment_id uuid unique,
  committed boolean not null default false
);
create index a_doctor_attempt_window on carelink_private.a_evidence_attempts(owner_id,created_at);
alter table carelink_private.a_doctor_policy enable row level security;
alter table carelink_private.a_evidence_attempts enable row level security;
revoke all on carelink_private.a_doctor_policy,carelink_private.a_evidence_attempts from public,anon,authenticated,service_role;

-- A confirmed Auth session is sufficient for the pre-role directory.
create function public.a_doctor_enrollment_context(p_owner uuid,p_login uuid,p_revision text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  perform 1 from auth.users u join auth.sessions s on s.user_id=u.id
    where u.id=p_owner and s.id=p_login and u.deleted_at is null
      and u.email_confirmed_at is not null and u.phone_confirmed_at is not null
      and u.email is not null and u.phone is not null
      and not coalesce((to_jsonb(u)->>'is_anonymous')::boolean,false)
      and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=clock_timestamp()
    for share of u,s;
  if not found or exists(select from public.profiles where id=p_owner and account_status<>'active')
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform 1 from carelink_private.a_doctor_policy where version=p_revision and is_current for share;
  if not found then raise exception 'CONSENT_POLICY_CHANGED'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]')
    from public.hospitals where account_status='active' and verification_status='approved');
end $$;

-- Reserve randomized private paths before the first upload so even interrupted
-- requests can be cleaned. The service never accepts paths from a browser.
create function public.a_reserve_doctor_evidence(p_owner uuid,p_login uuid,p_revision text,p_paths text[])
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,391554));
  perform public.a_doctor_enrollment_context(p_owner,p_login,p_revision);
  if exists(select from public.profiles where id=p_owner) or
    (select count(distinct path) from unnest(p_paths) path
      where path ~ ('^'||p_owner||'/[0-9a-f-]{36}[.](pdf|jpg|png)$'))<>3
    or cardinality(p_paths)<>3 then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  if (select count(*) from carelink_private.a_evidence_attempts where owner_id=p_owner
        and created_at>clock_timestamp()-interval '1 hour')>=5 then return false; end if;
  insert into carelink_private.a_evidence_attempts(owner_id,login_id,revision,paths)
    values(p_owner,p_login,p_revision,p_paths);
  return true;
end $$;

create function carelink_private.a_bind_doctor_stage() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare attempt carelink_private.a_evidence_attempts;
begin
  select * into attempt from carelink_private.a_evidence_attempts
    where owner_id=new.user_id and revision=new.consent_version
      and paths=array[new.licence_path,new.degree_path,new.photo_path]
      and enrollment_id is null and created_at>clock_timestamp()-interval '10 minutes' for update;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform public.a_doctor_enrollment_context(new.user_id,attempt.login_id,new.consent_version);
  if not exists(select from auth.users where id=new.user_id and phone=new.phone and lower(email)=new.email)
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  update carelink_private.a_evidence_attempts set enrollment_id=new.id where id=attempt.id;
  return new;
end $$;
revoke all on function carelink_private.a_bind_doctor_stage() from public,anon,authenticated,service_role;
create trigger a_bind_doctor_stage before insert on carelink_private.doctor_enrollments
  for each row execute function carelink_private.a_bind_doctor_stage();

-- Remove bypasses for the service. The owner executes the previous transaction
-- only after checking the same confirmed session, contacts and current policy.
revoke execute on function public.a_complete_doctor_enrollment(uuid,jsonb) from service_role;
revoke execute on function public.register_doctor(jsonb) from service_role;
create function public.a_complete_doctor_enrollment(owner_id uuid,payload jsonb,p_login uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare attempt carelink_private.a_evidence_attempts; receipt jsonb;
begin
  select a.* into attempt from carelink_private.a_evidence_attempts a
    join carelink_private.doctor_enrollments e on e.id=a.enrollment_id
    join auth.users u on u.id=e.user_id and lower(u.email)=e.email and u.phone=e.phone
    where a.owner_id=$1 and a.login_id=$3 and not a.committed
      and e.id=($2->>'enrollmentId')::uuid and e.expires_at>clock_timestamp()
      and e.consent_version=a.revision for update of a,u;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform public.a_doctor_enrollment_context($1,$3,attempt.revision);
  receipt:=public.a_complete_doctor_enrollment($1,$2);
  update carelink_private.a_evidence_attempts set committed=true where id=attempt.id;
  return receipt;
end $$;

-- A trusted cleanup worker deletes only expired uncommitted paths. Rows
-- remain retryable until Storage acknowledges deletion.
create function public.a_expired_doctor_evidence(p_deleted uuid default null) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  delete from carelink_private.a_evidence_attempts where created_at<clock_timestamp()-interval '1 hour'
    and (committed or id=p_deleted);
  delete from carelink_private.doctor_enrollments where expires_at<=clock_timestamp();
  return (select coalesce(jsonb_agg(to_jsonb(t)),'[]') from
    (select id,paths from carelink_private.a_evidence_attempts where not committed
      and created_at<clock_timestamp()-interval '1 hour' order by created_at limit 20) t);
end $$;
revoke all on function public.a_doctor_enrollment_context(uuid,uuid,text),
  public.a_reserve_doctor_evidence(uuid,uuid,text,text[]),
  public.a_complete_doctor_enrollment(uuid,jsonb,uuid),public.a_expired_doctor_evidence(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.a_doctor_enrollment_context(uuid,uuid,text),
  public.a_reserve_doctor_evidence(uuid,uuid,text,text[]),
  public.a_complete_doctor_enrollment(uuid,jsonb,uuid),public.a_expired_doctor_evidence(uuid)
  to service_role;
commit;
