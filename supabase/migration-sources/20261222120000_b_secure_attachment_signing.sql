-- B attachment signing capability. Browser callers receive only a short-lived opaque ticket.
-- Storage paths are resolved only by the service-role Edge signer.
begin;

do $$ begin
  if to_regprocedure('public.b_get_my_attachment_path(uuid)') is null
     or to_regprocedure('public.c_clinical_context(uuid,text)') is null
     or to_regprocedure('public.c_clinical_report_target(uuid)') is null
     or to_regprocedure('carelink_private.b_doctor_clinical_context(uuid,uuid,uuid,text)') is null then
    raise exception 'Reviewed A/B/C attachment authorization bridges are required';
  end if;
end $$;

create table carelink_private.b_attachment_download_grants (
  ticket uuid primary key default gen_random_uuid(),
  attachment_id uuid not null references public.b_record_attachments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  login_id uuid not null references carelink_private.logins(id) on delete cascade,
  audience text not null check (audience in ('patient','doctor')),
  patient_id uuid not null references public.patients(id) on delete cascade,
  storage_path text not null,
  storage_bucket text not null,
  session_id uuid references public.access_sessions(id) on delete cascade,
  workplace_id uuid,
  access_expires_at timestamptz not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz not null default statement_timestamp(),
  check ((audience='doctor') = (session_id is not null and workplace_id is not null)),
  check (expires_at <= access_expires_at)
);
alter table carelink_private.b_attachment_download_grants enable row level security;
revoke all on carelink_private.b_attachment_download_grants from public,anon,authenticated,service_role;

-- The legacy patient helper exposes object_path and is no longer needed by the
-- client. Keep it unavailable to every API role; the Edge signer uses tickets.
revoke all on function public.b_get_my_attachment_path(uuid) from public,anon,authenticated,service_role;

-- Internal resolver. It derives the actor and current login from the caller JWT,
-- then returns data only to the trusted SECURITY DEFINER routines below.
create function carelink_private.b_attachment_download_scope(
  p_attachment_id uuid,p_expected_session_id uuid default null,p_expected_workplace_id uuid default null
)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $scope$
declare l carelink_private.logins; p uuid; r public.b_medical_records%rowtype;
  a jsonb; target jsonb; deadline timestamptz; f public.b_record_attachments%rowtype;
begin
  l:=carelink_private.require_login();
  if l.site<>'portal' or p_attachment_id is null then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select * into f from public.b_record_attachments where id=p_attachment_id;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;

  if l.role='patient' then
    if p_expected_session_id is not null or p_expected_workplace_id is not null then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    select id into p from public.patients where user_id=l.user_id;
    if p is null or not exists(select from public.role_assignments x
      where x.user_id=l.user_id and x.role='patient' and x.status='active'
        and x.context_type is null and x.context_id is null) then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    deadline:=l.expires_at;
    if exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=p
        and x.status='pending_patient' and x.expires_at>statement_timestamp()
        and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine') then
      select least(l.expires_at,x.expires_at) into deadline from public.b_report_submissions x
        where x.id=f.submission_id and x.patient_id=p;
    end if;
    if not (
      exists(select from public.b_medical_records x where x.id=f.record_id and x.patient_id=p
        and x.status='active' and f.storage_bucket in ('medical-files','b-private-reports'))
      or exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=p
        and x.status='pending_patient' and x.expires_at>statement_timestamp()
        and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine')
    ) then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
    return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','patient',
      'patientId',p,'sessionId',null,'workplaceId',null,'accessExpiresAt',deadline);
  end if;

  if l.role<>'doctor' or l.context_id is null or l.context_type not in ('hospital','clinic')
     or p_expected_session_id is null or p_expected_workplace_id is null
     or l.context_id is distinct from p_expected_workplace_id
     or f.record_id is null or f.storage_bucket<>'medical-files' then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  select * into r from public.b_medical_records x where x.id=f.record_id and x.status='active'
    and x.visibility='shared' and x.record_type in ('lab','imaging');
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  a:=public.c_clinical_context(r.patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(r.patient_id,(a->>'sessionId')::uuid,
    l.context_id,'report_read');
  if a->>'workplaceId' is distinct from l.context_id::text
     or a->>'sessionId' is distinct from p_expected_session_id::text then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  target:=public.c_clinical_report_target(r.id);
  if target->>'eligible' is distinct from 'true' or target->>'patientId' is distinct from r.patient_id::text then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  begin deadline:=(a->>'expiresAt')::timestamptz;
  exception when others then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end;
  if deadline is null or not isfinite(deadline) or deadline<=statement_timestamp() then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','doctor',
    'patientId',r.patient_id,'sessionId',a->'sessionId','workplaceId',a->'workplaceId',
    'accessExpiresAt',deadline);
end;
$scope$;
revoke all on function carelink_private.b_attachment_download_scope(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

-- Retain this established API name for the Edge Function, but return no bucket or
-- Storage path. The UUID ticket is a one-use capability and is bound to this login.
create function carelink_private.b_create_attachment_download_ticket(
  p_attachment_id uuid,p_session_id uuid,p_workplace_id uuid
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $prepare$
declare scope jsonb; l carelink_private.logins; token uuid; access_deadline timestamptz; ticket_deadline timestamptz;
begin
  l:=carelink_private.require_login();
  scope:=carelink_private.b_attachment_download_scope(p_attachment_id,p_session_id,p_workplace_id);
  access_deadline:=(scope->>'accessExpiresAt')::timestamptz;
  ticket_deadline:=least(access_deadline,statement_timestamp()+interval '2 minutes');
  if ticket_deadline<=statement_timestamp() then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  insert into carelink_private.b_attachment_download_grants(
    attachment_id,user_id,login_id,audience,patient_id,storage_path,storage_bucket,
    session_id,workplace_id,access_expires_at,expires_at)
  values(p_attachment_id,l.user_id,l.id,scope->>'audience',(scope->>'patientId')::uuid,
    scope->>'path',scope->>'bucket',nullif(scope->>'sessionId','')::uuid,
    nullif(scope->>'workplaceId','')::uuid,access_deadline,ticket_deadline)
  returning ticket into token;
  delete from carelink_private.b_attachment_download_grants
    where expires_at<statement_timestamp()-interval '1 hour';
  return jsonb_build_object('ticket',token,'audience',scope->>'audience','expiresAt',access_deadline,
    'sessionId',scope->'sessionId','workplaceId',scope->'workplaceId');
end;
$prepare$;
revoke all on function carelink_private.b_create_attachment_download_ticket(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

create or replace function public.b_get_my_attachment_location(p_attachment_id uuid)
returns jsonb language sql security definer set search_path=pg_catalog,public,carelink_private as $$
  select carelink_private.b_create_attachment_download_ticket($1,null,null)
$$;
revoke all on function public.b_get_my_attachment_location(uuid) from public,anon;
grant execute on function public.b_get_my_attachment_location(uuid) to authenticated;

create function public.b_get_my_attachment_location(
  p_attachment_id uuid,p_session_id uuid,p_workplace_id uuid
) returns jsonb language sql security definer set search_path=pg_catalog,public,carelink_private as $$
  select carelink_private.b_create_attachment_download_ticket($1,$2,$3)
$$;
revoke all on function public.b_get_my_attachment_location(uuid,uuid,uuid) from public,anon;
grant execute on function public.b_get_my_attachment_location(uuid,uuid,uuid) to authenticated;

-- The service role can exchange a ticket for one private path. The exchange is
-- single-use and independently rechecks login, assignment, session, and record state.
create function public.b_consume_attachment_download_ticket(p_ticket uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $consume$
declare g carelink_private.b_attachment_download_grants%rowtype; l carelink_private.logins;
  f public.b_record_attachments%rowtype; r public.b_medical_records%rowtype;
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  select * into g from carelink_private.b_attachment_download_grants
    where ticket=p_ticket and consumed_at is null and expires_at>statement_timestamp() for update;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select x.* into l from carelink_private.logins x join auth.sessions s on s.id=x.id and s.user_id=x.user_id
    where x.id=g.login_id and x.user_id=g.user_id and x.site='portal' and x.role=g.audience::public.user_role
      and x.ended_at is null and x.expires_at>statement_timestamp()
      and carelink_private.allowed(x.user_id,x.site,x.role,x.context_type,x.context_id);
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select * into f from public.b_record_attachments x where x.id=g.attachment_id;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;

  if g.audience='patient' then
    if not exists(select from public.patients p join public.profiles u on u.id=p.user_id and u.account_status='active'
      join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient' and ra.status='active'
        and ra.context_id is null and ra.context_type is null
      where p.id=g.patient_id and p.user_id=g.user_id)
      or f.object_path is distinct from g.storage_path or f.storage_bucket is distinct from g.storage_bucket
      or not (exists(select from public.b_medical_records x where x.id=f.record_id and x.patient_id=g.patient_id
          and x.status='active' and f.storage_bucket in ('medical-files','b-private-reports'))
        or exists(select from public.b_report_submissions x where x.id=f.submission_id and x.patient_id=g.patient_id
          and x.status='pending_patient' and x.expires_at>statement_timestamp()
          and x.storage_state='quarantined' and x.purge_completed_at is null and f.storage_bucket='quarantine')) then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
  else
    select * into r from public.b_medical_records x where x.id=f.record_id and x.patient_id=g.patient_id
      and x.status='active' and x.visibility='shared' and x.record_type in ('lab','imaging');
    if not found or f.storage_bucket<>'medical-files' or f.storage_path is distinct from g.storage_path
      or f.storage_bucket is distinct from g.storage_bucket
      or not exists(select from public.access_sessions s where s.id=g.session_id and s.patient_id=g.patient_id
        and s.doctor_user_id=g.user_id and s.context_id=g.workplace_id and s.login_id=g.login_id
        and s.type='appointment' and s.appointment_id is not null and carelink_private.usable(s))
      or l.context_id is distinct from g.workplace_id
      or not exists(select from public.b_record_attachments x where x.id=f.id and x.record_id=r.id)
      or (r.record_source='lab_submitted' and not exists(select from public.b_report_submissions s
        where s.medical_record_id=r.id and s.patient_id=g.patient_id and s.status='accepted' and s.purge_completed_at is null))
      or r.record_source not in ('lab_submitted','patient_uploaded') then
      raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
    end if;
    if g.access_expires_at<=statement_timestamp() then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  end if;
  update carelink_private.b_attachment_download_grants set consumed_at=statement_timestamp()
    where ticket=g.ticket and consumed_at is null;
  return jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience',g.audience,
    'expiresAt',g.access_expires_at,'sessionId',g.session_id,'workplaceId',g.workplace_id);
end;
$consume$;
revoke all on function public.b_consume_attachment_download_ticket(uuid) from public,anon,authenticated;
grant execute on function public.b_consume_attachment_download_ticket(uuid) to service_role;

-- Revalidate under the original caller JWT after signing, and audit before the URL
-- can leave the Edge Function. Failure means the URL is discarded.
create function public.b_confirm_my_attachment_download(p_ticket uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $confirm$
declare g carelink_private.b_attachment_download_grants%rowtype; scope jsonb; l carelink_private.logins;
begin
  l:=carelink_private.require_login();
  select * into g from carelink_private.b_attachment_download_grants
    where ticket=p_ticket and user_id=l.user_id and login_id=l.id and consumed_at is not null
      and confirmed_at is null and expires_at>statement_timestamp() for update;
  if not found then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  scope:=carelink_private.b_attachment_download_scope(g.attachment_id,g.session_id,g.workplace_id);
  if scope->>'audience' is distinct from g.audience or scope->>'patientId' is distinct from g.patient_id::text
     or scope->>'sessionId' is distinct from g.session_id::text
     or scope->>'workplaceId' is distinct from g.workplace_id::text
     or scope->>'path' is distinct from g.storage_path or scope->>'bucket' is distinct from g.storage_bucket
     or (scope->>'accessExpiresAt')::timestamptz<=statement_timestamp() then
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
  perform public.log_audit('file.url_issued','record_attachment',g.attachment_id,
    case when g.audience='doctor' then jsonb_build_object('sessionId',g.session_id,'workplaceId',g.workplace_id)
      else '{}'::jsonb end);
  update carelink_private.b_attachment_download_grants set confirmed_at=statement_timestamp()
    where ticket=g.ticket and confirmed_at is null;
  return jsonb_build_object('audience',g.audience,'expiresAt',scope->'accessExpiresAt',
    'sessionId',g.session_id,'workplaceId',g.workplace_id);
end;
$confirm$;
revoke all on function public.b_confirm_my_attachment_download(uuid) from public,anon;
grant execute on function public.b_confirm_my_attachment_download(uuid) to authenticated;

commit;
