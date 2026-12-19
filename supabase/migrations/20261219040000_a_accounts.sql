-- Only the login guard can attest to a fresh password exchange. A successful
-- confirmation applies to one target in one admin login for at most two minutes.
alter table carelink_private.logins
  add column suspension_target uuid,
  add column confirmed_until timestamptz;

create function public.a_confirm_suspension(current_login uuid, fresh_login uuid, target uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare actor uuid;
begin
  if $1=$2 or $3 is null then raise exception 'REAUTH_REQUIRED'; end if;
  update carelink_private.logins l set ended_at=clock_timestamp(),updated_at=clock_timestamp()
    where l.id=$2 and l.role='main_admin' and l.ended_at is null
      and l.created_at>clock_timestamp()-interval '2 minutes'
      and exists(select from auth.sessions a where a.id=l.id and a.user_id=l.user_id)
    returning l.user_id into actor;
  if actor is null or actor=$3 then raise exception 'FORBIDDEN'; end if;
  update carelink_private.logins l set suspension_target=$3,confirmed_until=clock_timestamp()+interval '2 minutes',
    updated_at=clock_timestamp()
    where l.id=$1 and l.user_id=actor and l.role='main_admin' and l.ended_at is null
      and l.expires_at>clock_timestamp() and carelink_private.allowed(actor,'admin','main_admin',null,null)
      and exists(select from auth.sessions a where a.id=l.id and a.user_id=actor);
  if not found then raise exception 'REAUTH_REQUIRED'; end if;
  perform public.log_audit('auth.reauthenticated','profile',$3,'{}',actor,'main_admin');
end $$;
revoke all on function public.a_confirm_suspension(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.a_confirm_suspension(uuid,uuid,uuid) to service_role;

-- Switching away and back must not preserve a confirmation.
create function carelink_private.clear_confirmation() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  new.suspension_target := null;
  new.confirmed_until := null;
  return new;
end $$;
revoke all on function carelink_private.clear_confirmation() from public,anon,authenticated,service_role;
create trigger a_clear_confirmation before update of role,ended_at on carelink_private.logins
  for each row execute function carelink_private.clear_confirmation();

create function public.set_account_status(user_id uuid, status public.account_status, reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  admin carelink_private.logins := carelink_private.require_login('main_admin');
  prior public.account_status;
  closed uuid;
  event text;
begin
  if admin.user_id=$1 then raise exception 'FORBIDDEN'; end if;
  if $2 is null or $2='inactive' or nullif(btrim($3),'') is null or length($3)>1000 then
    raise exception 'VALIDATION_FAILED';
  end if;
  if $2='suspended' then
    update carelink_private.logins l set suspension_target=null,confirmed_until=null
      where l.id=admin.id and l.suspension_target=$1 and l.confirmed_until>clock_timestamp()
        and l.role='main_admin' and l.ended_at is null and l.expires_at>clock_timestamp();
    if not found then raise exception 'REAUTH_REQUIRED'; end if;
  end if;
  select p.account_status into prior from public.profiles p where p.id=$1 for update;
  if not found or prior='inactive' or prior=$2 then raise exception 'INVALID_TRANSITION'; end if;
  update public.profiles set account_status=$2,updated_at=clock_timestamp() where id=$1;
  if $2='suspended' then
    event := 'account.suspended';
    for closed in update carelink_private.logins l set ended_at=clock_timestamp(),updated_at=clock_timestamp()
      where l.user_id=$1 and l.ended_at is null returning id loop
      perform carelink_private.close_access(closed);
    end loop;
    -- Close sessions where the suspended user was the patient, too.
    for closed in update public.access_sessions s set ended_at=clock_timestamp(),updated_at=clock_timestamp()
      from public.patients p where p.user_id=$1 and p.id=s.patient_id and s.ended_at is null returning s.id loop
      perform public.log_audit('access.session_ended','access_session',closed);
    end loop;
  else
    event := 'account.reactivated';
  end if;
  insert into public.investigation_notes(entity_type,entity_id,author_user_id,note)
    values('profile',$1,admin.user_id,btrim($3));
  perform public.log_audit(event,'profile',$1,jsonb_build_object('previous',prior));
  perform public.notify($1,event,'Account status updated','Your account status has changed.',
    'profile',$1,event||'.'||gen_random_uuid()::text);
end $$;

-- Match a confirmed Auth identity. An email address alone cannot create credentials.
create function public.provision_org_user(org_type text, org_id uuid, email text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  admin carelink_private.logins := carelink_private.require_login('main_admin');
  address text := lower(btrim($3));
  member uuid;
  assignment uuid;
  wanted public.user_role;
begin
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
  if member=admin.user_id then raise exception 'FORBIDDEN'; end if;
  insert into public.profiles(id,email,full_name) values(member,address,address) on conflict do nothing;
  perform 1 from public.profiles p where p.id=member and lower(p.email)=address and p.account_status='active' for share;
  if not found then raise exception 'FORBIDDEN'; end if;
  insert into public.role_assignments(user_id,role,status,context_type,context_id)
    values(member,wanted,'active',$1::public.context_type,$2) on conflict do nothing returning id into assignment;
  if not found then raise exception 'DUPLICATE_ACTIVE_REQUEST'; end if;
  perform public.log_audit('account.provisioned','role_assignment',assignment,
    jsonb_build_object('organization', $2, 'role', wanted),admin.user_id,'main_admin');
  perform public.notify(member,'account.provisioned','Organization access added',
    'An administrator assigned you a staff role.','role_assignment',assignment,'provision.'||assignment);
  return jsonb_build_object('id',member);
end $$;
revoke all on function public.set_account_status(uuid,public.account_status,text),
  public.provision_org_user(text,uuid,text) from public,anon,service_role;
grant execute on function public.set_account_status(uuid,public.account_status,text),
  public.provision_org_user(text,uuid,text) to authenticated;
