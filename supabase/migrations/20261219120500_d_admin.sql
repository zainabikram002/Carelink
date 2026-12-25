-- Module D. Only the eight typed entry points may invoke the transition engine.
create unique index d_open_clinic on public.private_clinic_applications
  (doctor_id,lower(trim(payload->>'name')))
  where status in ('pending','info_requested','approved','suspended');

create function carelink_private.d_change(op text, target uuid, body jsonb, decision text, reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  l carelink_private.logins := carelink_private.require_login();
  doc uuid; hospital uuid; recipient uuid; initiator uuid; applicant uuid;
  clinic boolean := op in ('apply','clinic_review','withdraw_clinic');
  entity text := case when clinic then 'clinic' else 'affiliation' end;
  old_status request_status; dest request_status;
  clinic_name text;
begin
  if op in ('invite','review') then
    if l.role <> 'hospital_admin' or l.context_id is null then raise exception 'FORBIDDEN'; end if;
    hospital := l.context_id;
  elsif op='clinic_review' then
    if l.role <> 'main_admin' then raise exception 'FORBIDDEN'; end if;
  else
    if l.role <> 'doctor' then raise exception 'FORBIDDEN'; end if;
    select id into doc from doctors where user_id=l.user_id;
    if doc is null then raise exception 'FORBIDDEN'; end if;
  end if;
  if op in ('submit','respond','apply') and
    (jsonb_typeof(body) is distinct from 'object' or octet_length(body::text)>8192) then
    raise exception 'VALIDATION_FAILED';
  end if;
  if op='apply' then
    if coalesce(length(trim(body->>'name')),0) not between 1 and 150 then raise exception 'VALIDATION_FAILED'; end if;
    insert into private_clinic_applications(doctor_id,payload) values(doc,body) returning id,status into target,dest;
  elsif op in ('invite','submit') then
    if op='invite' then
      if hospital is distinct from target then raise exception 'FORBIDDEN'; end if;
      select d.id into doc from doctors d join profiles p on p.id=d.user_id
        where lower(p.email)=lower(trim(reason)) and p.account_status='active';
    end if;
    hospital := target;
    if doc is null or not exists(select from hospitals where id=hospital and account_status='active'
      and verification_status='approved') then raise exception 'VALIDATION_FAILED'; end if;
    insert into doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,info)
      values(doc,hospital,l.user_id,coalesce(body,'{}')) returning id,status into target,dest;
  else
    if clinic then
      select status,doctor_id,trim(payload->>'name') into old_status,applicant,clinic_name
        from private_clinic_applications where id=target for update;
    else
      select status,doctor_id,hospital_id,initiated_by into old_status,applicant,hospital,initiator
        from doctor_hospital_affiliations where id=target for update;
    end if;
    if applicant is null or (doc is not null and doc<>applicant)
      or (op='review' and hospital is distinct from l.context_id) then raise exception 'FORBIDDEN'; end if;
    doc := applicant;
    if op in ('review','clinic_review') then
      if decision in ('reject','request_info','suspend','end') and nullif(trim(reason),'') is null then
        raise exception 'VALIDATION_FAILED';
      end if;
      -- An invitation cannot be approved on the doctor's behalf.
      if op='review' and old_status='pending' and not exists
        (select from doctors where id=doc and user_id=initiator) then raise exception 'INVALID_TRANSITION'; end if;
      dest := case
        when decision='approve' and old_status='pending' then 'approved'
        when decision='reject' and old_status='pending' then 'rejected'
        when decision='request_info' and old_status='pending' then 'info_requested'
        when decision='suspend' and old_status='approved' then 'suspended'
        when decision='reinstate' and old_status='suspended' then 'approved'
        when decision='end' and old_status in ('approved','suspended') then 'ended' end;
    elsif op='accept' and initiator<>l.user_id and old_status='pending' then dest:='approved';
    elsif op='respond' and old_status='info_requested' then dest:='pending';
    elsif op in ('withdraw_clinic','withdraw_affiliation') and old_status in ('pending','info_requested') then dest:='withdrawn';
    end if;
    if dest is null then raise exception 'INVALID_TRANSITION'; end if;
    if clinic then
      update private_clinic_applications set status=dest,updated_at=now(),note=reason,
        reviewer_id=l.user_id,reviewed_at=now() where id=target;
      if dest='approved' then
        insert into clinic_locations(doctor_id,application_id,name,verification_status,account_status)
          values(doc,target,clinic_name,'approved','active')
          on conflict(application_id) do update set account_status='active',updated_at=now();
      elsif dest in ('ended','suspended') then
        update clinic_locations set account_status='inactive',updated_at=now() where application_id=target;
      end if;
    else
      update doctor_hospital_affiliations set status=dest,updated_at=now(),note=reason,
        info=case when op='respond' then info || body else info end,
        reviewer_id=case when op='review' then l.user_id end,reviewed_at=case when op='review' then now() end
        where id=target;
    end if;
  end if;
  perform public.log_audit(entity||'.'||op,entity,target,jsonb_build_object('status',dest),l.user_id,l.role);
  for recipient in
    select user_id from doctors where id=doc and l.role<>'doctor'
    union select user_id from role_assignments where status='active' and l.role='doctor'
      and ((clinic and role='main_admin') or (role='hospital_admin' and context_id=hospital))
  loop
    perform public.notify(recipient,entity,'Request updated',entity||' · '||dest,entity,target,gen_random_uuid()::text);
  end loop;
  return jsonb_build_object('id',target,'status',dest);
exception when unique_violation then raise exception 'DUPLICATE_ACTIVE_REQUEST';
end $$;
revoke all on function carelink_private.d_change from public,anon,authenticated,service_role;

create function public.submit_affiliation_request(hospital_id uuid, info jsonb) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('submit',$1,$2,null,null)
$$;
revoke all on function public.submit_affiliation_request from public,anon,service_role;
grant execute on function public.submit_affiliation_request to authenticated;

create function public.respond_affiliation_info(id uuid, info jsonb) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('respond',$1,$2,null,null)
$$;
revoke all on function public.respond_affiliation_info from public,anon,service_role;
grant execute on function public.respond_affiliation_info to authenticated;

create function public.accept_hospital_invite(id uuid) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('accept',$1,null,null,null)
$$;
revoke all on function public.accept_hospital_invite from public,anon,service_role;
grant execute on function public.accept_hospital_invite to authenticated;

create function public.withdraw_request(kind text, id uuid) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('withdraw_'||$1,$2,null,null,null)
$$;
revoke all on function public.withdraw_request from public,anon,service_role;
grant execute on function public.withdraw_request to authenticated;

create function public.invite_doctor(hospital_id uuid, doctor_email text) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('invite',$1,null,null,$2)
$$;
revoke all on function public.invite_doctor from public,anon,service_role;
grant execute on function public.invite_doctor to authenticated;

create function public.review_affiliation(id uuid, decision text, note text) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('review',$1,null,$2,$3)
$$;
revoke all on function public.review_affiliation from public,anon,service_role;
grant execute on function public.review_affiliation to authenticated;

create function public.submit_clinic_application(payload jsonb) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('apply',null,$1,null,null)
$$;
revoke all on function public.submit_clinic_application from public,anon,service_role;
grant execute on function public.submit_clinic_application to authenticated;

create function public.review_clinic_application(id uuid, decision text, note text) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
  select carelink_private.d_change('clinic_review',$1,null,$2,$3)
$$;
revoke all on function public.review_clinic_application from public,anon,service_role;
grant execute on function public.review_clinic_application to authenticated;

-- Private projections. Only the authenticated RPC below exposes results.
create view carelink_private.v_hospital_stats as
select hospital_id, count(*) filter(where status='approved') as affiliated,
 count(*) filter(where status='pending') as pending,
 count(*) filter(where status='suspended') as suspended
 from public.doctor_hospital_affiliations group by hospital_id;

create view carelink_private.v_platform_stats as select
 (select count(*) from public.patients) patients,
 (select count(*) from public.doctors) doctors,
 (select count(*) from public.hospitals) hospitals,
 (select count(*) from public.laboratories) laboratories,
 (select count(*) from public.clinic_locations) clinics,
 (select count(*) from public.security_flags where resolved_at is null) flags,
 (select count(*) from public.access_sessions where type='emergency' and ended_at is null and expires_at>now()) emergencies;

create view carelink_private.v_admin_activity as
 select id,actor_user_id as "actorUserId",action,created_at as "createdAt"
 from public.audit_logs order by chain_position desc limit 100;

create view carelink_private.v_emergency_feed as
 select e.id, 'CL-••••-' || right(p.carelink_id,4) as "patientMaskedId",
 s.doctor_user_id as "doctorUserId",s.started_at as "openedAt",e.status
 from public.emergency_access_logs e join public.access_sessions s on s.id=e.session_id
 join public.patients p on p.id=s.patient_id order by s.started_at desc;

create function public.d_dashboard(section text) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login();
begin
 if l.role='hospital_admin' then
   if section='hospital' then
     return coalesce((select to_jsonb(v)-'hospital_id' from carelink_private.v_hospital_stats v
      where hospital_id=l.context_id),'{"affiliated":0,"pending":0,"suspended":0}');
   elsif section='queue' then
     return coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',p.full_name,
       'kind','affiliation','status',a.status,'invitation',a.initiated_by<>d.user_id,
       'doctorId',d.id,'department',left(a.info->>'department',120),
       'registration',d.registration_number,'licence',v.status,'createdAt',a.created_at) order by a.created_at desc)
       from doctor_hospital_affiliations a join doctors d on d.id=a.doctor_id
       join profiles p on p.id=d.user_id left join doctor_verifications v on v.doctor_id=d.id
       where a.hospital_id=l.context_id and a.status in ('pending','info_requested','approved','suspended')),'[]');
   end if;
 elsif l.role='main_admin' then
   if section='platform' then return (select to_jsonb(v) from carelink_private.v_platform_stats v);
   elsif section='activity' then return (select coalesce(jsonb_agg(v),'[]') from carelink_private.v_admin_activity v);
   elsif section='emergency' then return (select coalesce(jsonb_agg(v),'[]') from carelink_private.v_emergency_feed v);
   elsif section='queue' then
     return (select coalesce(jsonb_agg(v order by v."createdAt"),'[]') from (
       select a.id,'clinic' kind,a.payload->>'name' as name,a.status::text,a.created_at as "createdAt"
       from private_clinic_applications a where a.status in ('pending','approved','suspended','info_requested')
       union all select v.id,'doctor',p.full_name,v.status::text,v.created_at from doctor_verifications v
       join doctors d on v.doctor_id=d.id join profiles p on p.id=d.user_id where v.status='pending'
       union all select v.id,case when v.hospital_id is null then 'laboratory' else 'hospital' end,
       coalesce(h.name,b.name),v.status::text,v.created_at from org_verifications v
       left join hospitals h on h.id=v.hospital_id left join laboratories b on b.id=v.laboratory_id where v.status='pending'
     ) v);
   end if;
 end if;
 raise exception 'FORBIDDEN';
end $$;
revoke all on function public.d_dashboard from public,anon,service_role;
grant execute on function public.d_dashboard to authenticated;

create function public.d_directory(section text) returns jsonb
language plpgsql stable security definer set search_path=public,pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login('main_admin');
begin
 if section='people' then
   return (select coalesce(jsonb_agg(v),'[]') from (
     select p.id,coalesce('CL-••••-'||right(t.carelink_id,4),p.full_name) as name,p.account_status as status
     from profiles p left join patients t on t.user_id=p.id where p.id<>l.user_id
     order by p.created_at desc) v);
 elsif section='hospital' then
   return (select coalesce(jsonb_agg(v),'[]') from (select id,name,account_status as status,verification_status as verification from hospitals) v);
 elsif section='laboratory' then
   return (select coalesce(jsonb_agg(v),'[]') from (select id,name,account_status as status,verification_status as verification from laboratories) v);
 elsif section='flags' then
   return (select coalesce(jsonb_agg(v),'[]') from (select id,kind as name,'open' as status from security_flags where resolved_at is null) v);
 end if;
 raise exception 'VALIDATION_FAILED';
end $$;

create function public.add_investigation_note(entity_type text,entity_id uuid,note text) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare l carelink_private.logins := carelink_private.require_login('main_admin'); result uuid;
begin
 if $1 is distinct from 'security_flag' or not exists(select from security_flags where id=$2 and resolved_at is null)
   or coalesce(length(trim($3)),0) not between 1 and 1000 then raise exception 'VALIDATION_FAILED'; end if;
 insert into investigation_notes(entity_type,entity_id,note,author_user_id)
   values($1,$2,trim($3),l.user_id) returning id into result;
 perform public.log_audit('flag.note','security_flag',$2,'{}',l.user_id,l.role);
 return jsonb_build_object('id',result);
end $$;
revoke all on function public.d_directory,public.add_investigation_note from public,anon,service_role;
grant execute on function public.d_directory,public.add_investigation_note to authenticated;

-- Broadcast only a refresh signal. Never publish emergency_access_logs or clinical data.
create table public.d_feed_signal (
  singleton boolean primary key default true check (singleton),
  changed_at timestamptz not null default now()
);
alter table public.d_feed_signal enable row level security;
revoke all on table public.d_feed_signal from public,anon,authenticated,service_role;
grant select on public.d_feed_signal to authenticated;
create function carelink_private.d_can_monitor() returns boolean
language sql stable security definer set search_path=public,pg_temp as $$
  select (carelink_private.active_login()).role='main_admin'
$$;
revoke all on function carelink_private.d_can_monitor from public,anon,service_role;
grant execute on function carelink_private.d_can_monitor to authenticated;
create policy d_monitor on public.d_feed_signal for select to authenticated
 using ((select carelink_private.d_can_monitor()));
insert into public.d_feed_signal default values;

create function carelink_private.d_signal() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 update public.d_feed_signal set changed_at=clock_timestamp() where singleton;
 return null;
end $$;
revoke all on function carelink_private.d_signal from public,anon,authenticated,service_role;
create trigger d_emergency_refresh after insert or update on public.emergency_access_logs
 for each statement execute function carelink_private.d_signal();
do $$ begin
 if exists(select from pg_publication where pubname='supabase_realtime' and not puballtables) then
   alter publication supabase_realtime add table public.d_feed_signal;
 end if;
end $$;

-- A's trusted registration transaction supplies the newly created doctors.id.
-- Invoker rights intentionally require the caller to already have owner privileges.
create function carelink_private.d_enroll_affiliation(doctor_id uuid, hospital_id uuid, department text)
returns uuid language plpgsql security invoker set search_path = pg_catalog, pg_temp as $$
declare
  principal uuid;
  request_id uuid;
  recipient uuid;
begin
  if coalesce(length(btrim($3)),0) not between 1 and 120 then
    raise exception 'VALIDATION_FAILED';
  end if;
  select d.user_id into principal from public.doctors d
    join public.profiles p on p.id=d.user_id
    where d.id=$1 and p.account_status='active' for share;
  if principal is null then raise exception 'VALIDATION_FAILED'; end if;
  perform 1 from public.hospitals h
    where h.id=$2 and h.account_status='active' and h.verification_status='approved' for share;
  if not found then raise exception 'VALIDATION_FAILED'; end if;
  insert into public.doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,status,info)
    values ($1,$2,principal,'pending',jsonb_build_object('department',btrim($3)))
    on conflict do nothing returning id into request_id;
  if request_id is null then raise exception 'DUPLICATE_ACTIVE_REQUEST'; end if;
  perform public.log_audit('affiliation.submit','affiliation',request_id,
    jsonb_build_object('status','pending'),principal,'doctor');
  for recipient in select r.user_id from public.role_assignments r
      where r.role='hospital_admin' and r.status='active' and r.context_id=$2
  loop
    perform public.notify(recipient,'affiliation','Request submitted','Pending affiliation',
      'affiliation',request_id,'affiliation.submit.'||request_id);
  end loop;
  return request_id;
end $$;
revoke all on function carelink_private.d_enroll_affiliation(uuid,uuid,text)
  from public,anon,authenticated,service_role;
