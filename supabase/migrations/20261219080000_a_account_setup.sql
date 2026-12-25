-- Main admin remains the sole authorizer of staff access. A pending invitation
-- carries no role. Recheck approval and organization when Auth confirms the identity.
create table carelink_private.staff_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  org_type text not null check (org_type in ('hospital','laboratory')),
  org_id uuid not null,
  approver uuid not null references public.profiles(id),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp()+interval '1 hour',
  accepted_at timestamptz,
  cancelled_at timestamptz
);
alter table carelink_private.staff_invites enable row level security;
revoke all on carelink_private.staff_invites from public,anon,authenticated,service_role;
create unique index a_pending_invite on carelink_private.staff_invites(email)
  where accepted_at is null and cancelled_at is null;

create function carelink_private.assign_staff(org_type text, org_id uuid, email text, approver uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  address text := lower(btrim($3));
  member uuid;
  assignment uuid;
  wanted public.user_role;
begin
  if not carelink_private.allowed(approver,'admin','main_admin',null,null) then
    raise exception 'FORBIDDEN';
  end if;
  if address is null or length(address)>320 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
    or $1 is null or $1 not in ('hospital','laboratory') or $2 is null then
    raise exception 'VALIDATION_FAILED';
  end if;
  if $1='hospital' then
    wanted := 'hospital_admin';
    perform 1 from public.hospitals where id=$2 and account_status='active' and verification_status='approved' for share;
  else
    wanted := 'lab_staff';
    perform 1 from public.laboratories where id=$2 and account_status='active' and verification_status='approved' for share;
  end if;
  if not found then raise exception 'NOT_VERIFIED'; end if;
  select u.id into member from auth.users u where lower(u.email)=address and u.email_confirmed_at is not null
    and u.deleted_at is null for share;
  if not found then raise exception 'NOT_VERIFIED'; end if;
  if member=approver then raise exception 'FORBIDDEN'; end if;
  insert into public.profiles(id,email,full_name) values(member,address,address) on conflict do nothing;
  perform 1 from public.profiles p where p.id=member and lower(p.email)=address and account_status='active' for share;
  if not found then raise exception 'FORBIDDEN'; end if;
  insert into public.role_assignments(user_id,role,status,context_type,context_id)
    values(member,wanted,'active',$1::public.context_type,$2) on conflict do nothing returning id into assignment;
  if not found then raise exception 'DUPLICATE_ACTIVE_REQUEST'; end if;
  perform public.log_audit('account.provisioned','role_assignment',assignment,
    jsonb_build_object('organization', $2, 'role', wanted),approver,'main_admin');
  perform public.notify(member,'account.provisioned','Organization access added',
    'An administrator assigned you a staff role.','role_assignment',assignment,'provision.'||assignment);
  return jsonb_build_object('id',member);
end $$;

revoke all on function carelink_private.assign_staff(text,uuid,text,uuid) from public,anon,authenticated,service_role;
create or replace function public.provision_org_user(org_type text, org_id uuid, email text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login('main_admin');
begin
  return carelink_private.assign_staff($1,$2,$3,l.user_id);
end $$;

create function public.a_reserve_invite(org_type text, org_id uuid, email text) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login('main_admin');
  address text := lower(btrim($3));
  invitation uuid;
begin
  if address is null or length(address)>254 or address !~ '^[a-z0-9._+-]+@carelink[.]invalid$'
    then raise exception 'VALIDATION_FAILED'; end if;
  if $1='hospital' then
    perform 1 from public.hospitals where id=$2 and account_status='active' and verification_status='approved' for share;
  elsif $1='laboratory' then
    perform 1 from public.laboratories where id=$2 and account_status='active' and verification_status='approved' for share;
  else raise exception 'VALIDATION_FAILED'; end if;
  if not found then raise exception 'NOT_VERIFIED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(address,110));
  if exists(select from auth.users u where lower(u.email)=address and u.deleted_at is null) then
    raise exception 'DUPLICATE_ACTIVE_REQUEST';
  end if;
  update carelink_private.staff_invites i set cancelled_at=clock_timestamp()
    where i.email=address and i.accepted_at is null and i.cancelled_at is null and i.expires_at<=clock_timestamp();
  insert into carelink_private.staff_invites(email,org_type,org_id,approver)
    values(address,$1,$2,l.user_id) on conflict do nothing returning id into invitation;
  if not found then raise exception 'DUPLICATE_ACTIVE_REQUEST'; end if;
  perform public.log_audit('account.invited','staff_invite',invitation,jsonb_build_object('organization',$2));
  return invitation;
end $$;
revoke all on function public.a_reserve_invite(text,uuid,text) from public,anon,service_role;
grant execute on function public.a_reserve_invite(text,uuid,text) to authenticated;

create function public.a_cancel_invite(invitation uuid) returns void
language sql security definer set search_path=public,pg_temp as $$
  update carelink_private.staff_invites set cancelled_at=clock_timestamp()
    where id=$1 and accepted_at is null and cancelled_at is null
$$;

-- Always reserve an attempt, including for absent identities, before contacting Auth.
create function public.a_recovery_request(email text, website text) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  address text := lower(btrim($1));
  subject bytea := sha256(convert_to(address,'UTF8'));
begin
  if address is null or address !~ '^[a-z0-9._+-]+@carelink[.]invalid$' or length(address)>254 then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(address,111));
  if (select count(*) from public.auth_attempts where subject_hash=subject and kind='recovery'
    and created_at>clock_timestamp()-interval '10 minutes')>=3 then return false; end if;
  insert into public.auth_attempts(subject_hash,kind,succeeded,created_at)
    values(subject,'recovery',false,clock_timestamp());
  return exists(select from public.profiles p join auth.users u on u.id=p.id
    where lower(p.email)=address and lower(u.email)=address and u.email_confirmed_at is not null
      and u.deleted_at is null and exists(select from carelink_private.assignments(p.id,$2)));
end $$;

-- Only the Edge handler may supply the UID verified by the Auth exchange.
create function public.a_finish_setup(principal uuid, website text, purpose text) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  address text;
  invitation carelink_private.staff_invites;
  expired uuid;
begin
  select lower(u.email) into address from auth.users u where u.id=$1 and u.deleted_at is null
    and u.email_confirmed_at is not null for share;
  if address is null or address !~ '^[a-z0-9._+-]+@carelink[.]invalid$' then raise exception 'FORBIDDEN'; end if;
  if $3='invite' then
    select * into invitation from carelink_private.staff_invites i where i.email=address
      and i.cancelled_at is null and i.accepted_at is null and i.expires_at>clock_timestamp() for update;
    if not found or $2 is distinct from (case when invitation.org_type='hospital' then 'admin' else 'portal' end)
      then raise exception 'FORBIDDEN'; end if;
    perform carelink_private.assign_staff(invitation.org_type,invitation.org_id,address,invitation.approver);
    update carelink_private.staff_invites set accepted_at=clock_timestamp() where id=invitation.id;
  elsif $3='recovery' then
    if not exists(select from carelink_private.assignments($1,$2) r
        join public.profiles p on p.id=r.user_id where lower(p.email)=address) then raise exception 'FORBIDDEN'; end if;
    for expired in update carelink_private.logins set ended_at=clock_timestamp(),updated_at=clock_timestamp()
      where user_id=$1 and ended_at is null returning id loop
      perform carelink_private.close_access(expired);
    end loop;
  else raise exception 'VALIDATION_FAILED'; end if;
  perform public.log_audit(case when $3='invite' then 'account.invite_accepted' else 'auth.password_reset' end,
    'profile',$1,'{}',$1,null);
end $$;
revoke all on function public.a_recovery_request(text,text),public.a_finish_setup(uuid,text,text),
  public.a_cancel_invite(uuid) from public,anon,authenticated;
grant execute on function public.a_recovery_request(text,text),public.a_finish_setup(uuid,text,text),
  public.a_cancel_invite(uuid) to service_role;

create function public.a_setup_eligible(principal uuid, website text, purpose text) returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select from auth.users u where u.id=$1 and u.deleted_at is null
    and u.email_confirmed_at is not null and lower(u.email) ~ '^[a-z0-9._+-]+@carelink[.]invalid$'
    and case $3
      when 'recovery' then exists(select from carelink_private.assignments(u.id,$2) r
        join public.profiles p on p.id=r.user_id where lower(p.email)=lower(u.email))
      when 'invite' then exists(select from carelink_private.staff_invites i where i.email=lower(u.email)
        and i.accepted_at is null and i.cancelled_at is null and i.expires_at>statement_timestamp()
        and carelink_private.allowed(i.approver,'admin','main_admin',null,null)
        and ((i.org_type='hospital' and $2='admin' and exists(select from public.hospitals h
          where h.id=i.org_id and h.account_status='active' and h.verification_status='approved'))
          or (i.org_type='laboratory' and $2='portal' and exists(select from public.laboratories b
          where b.id=i.org_id and b.account_status='active' and b.verification_status='approved'))))
      else false end)
$$;
revoke all on function public.a_setup_eligible(uuid,text,text) from public,anon,authenticated;
grant execute on function public.a_setup_eligible(uuid,text,text) to service_role;
