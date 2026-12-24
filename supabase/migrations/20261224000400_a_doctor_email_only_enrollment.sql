-- Email confirmation may authorize a pending doctor application. Phone values
-- are stored only when Supabase Auth has confirmed them. This does not grant
-- clinical privileges or bypass licence / affiliation review.
begin;

alter table carelink_private.doctor_enrollments alter column phone drop not null;
alter table carelink_private.doctor_enrollments drop constraint if exists doctor_enrollments_phone_check;
alter table carelink_private.doctor_enrollments add constraint doctor_enrollments_phone_check
  check (phone is null or phone ~ '^\+[1-9][0-9]{7,14}$');
comment on column carelink_private.doctor_enrollments.phone is
  'Only populated when Supabase Auth confirms the number; NULL means no confirmed number was supplied.';

alter table carelink_private.a_evidence_attempts
  add column email_only boolean not null default false;

-- Explicitly record which trusted enrollment policy authorized this attempt.
create function public.a_doctor_enrollment_context(p_owner uuid,p_login uuid,p_revision text,p_email_only boolean)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if p_email_only is distinct from true then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform 1 from auth.users u join auth.sessions s on s.user_id=u.id
    where u.id=p_owner and s.id=p_login and u.deleted_at is null
      and u.email_confirmed_at is not null and u.email is not null
      and not coalesce((to_jsonb(u)->>'is_anonymous')::boolean,false)
      and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=clock_timestamp()
    for share of u,s;
  if not found or exists(select from public.profiles where id=p_owner)
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform 1 from carelink_private.a_doctor_policy where version=p_revision and is_current for share;
  if not found then raise exception 'CONSENT_POLICY_CHANGED'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]')
    from public.hospitals where account_status='active' and verification_status='approved');
end $$;

create function public.a_reserve_doctor_evidence(p_owner uuid,p_login uuid,p_revision text,p_paths text[],p_email_only boolean)
returns boolean language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
begin
  if p_email_only is distinct from true then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text,391554));
  perform public.a_doctor_enrollment_context(p_owner,p_login,p_revision,p_email_only);
  if exists(select from public.profiles where id=p_owner) or
    (select count(distinct path) from unnest(p_paths) path
      where path ~ ('^'||p_owner||'/[0-9a-f-]{36}[.](pdf|jpg|png)$'))<>3
    or cardinality(p_paths)<>3 then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  if (select count(*) from carelink_private.a_evidence_attempts where owner_id=p_owner
        and created_at>clock_timestamp()-interval '1 hour')>=5 then return false; end if;
  insert into carelink_private.a_evidence_attempts(owner_id,login_id,revision,paths,email_only)
    values(p_owner,p_login,p_revision,p_paths,p_email_only);
  return true;
end $$;

create or replace function carelink_private.a_bind_doctor_stage() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
declare attempt carelink_private.a_evidence_attempts;
begin
  select * into attempt from carelink_private.a_evidence_attempts
    where owner_id=new.user_id and revision=new.consent_version
      and paths=array[new.licence_path,new.degree_path,new.photo_path]
      and enrollment_id is null and created_at>clock_timestamp()-interval '10 minutes' for update;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform public.a_doctor_enrollment_context(new.user_id,attempt.login_id,new.consent_version,attempt.email_only);
  if not exists(select from auth.users u where u.id=new.user_id and lower(u.email)=new.email
      and u.email_confirmed_at is not null and (
        (attempt.email_only and (new.phone is null or (u.phone=new.phone and u.phone_confirmed_at is not null))) or
        (not attempt.email_only and u.phone=new.phone and u.phone_confirmed_at is not null)))
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  update carelink_private.a_evidence_attempts set enrollment_id=new.id where id=attempt.id;
  return new;
end $$;

create or replace function public.a_complete_doctor_enrollment(owner_id uuid,payload jsonb,p_login uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare attempt carelink_private.a_evidence_attempts; receipt jsonb;
begin
  select a.* into attempt from carelink_private.a_evidence_attempts a
    join carelink_private.doctor_enrollments e on e.id=a.enrollment_id
    join auth.users u on u.id=e.user_id and lower(u.email)=e.email
      and u.email_confirmed_at is not null and (
        (a.email_only and (e.phone is null or (u.phone=e.phone and u.phone_confirmed_at is not null))) or
        (not a.email_only and u.phone=e.phone and u.phone_confirmed_at is not null))
    where a.owner_id=$1 and a.login_id=$3 and not a.committed
      and e.id=($2->>'enrollmentId')::uuid and e.expires_at>clock_timestamp()
      and e.consent_version=a.revision for update of a,u;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform public.a_doctor_enrollment_context($1,$3,attempt.revision,attempt.email_only);
  receipt:=public.a_complete_doctor_enrollment($1,$2);
  update carelink_private.a_evidence_attempts set committed=true where id=attempt.id;
  return receipt;
end $$;

revoke all on function public.a_doctor_enrollment_context(uuid,uuid,text,boolean),
  public.a_reserve_doctor_evidence(uuid,uuid,text,text[],boolean)
  from public,anon,authenticated,service_role;
revoke execute on function public.a_doctor_enrollment_context(uuid,uuid,text),
  public.a_reserve_doctor_evidence(uuid,uuid,text,text[]) from service_role;
grant execute on function public.a_doctor_enrollment_context(uuid,uuid,text,boolean),
  public.a_reserve_doctor_evidence(uuid,uuid,text,text[],boolean) to service_role;
commit;
