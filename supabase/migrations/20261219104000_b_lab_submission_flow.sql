-- Live B laboratory lookup, inbox, submission, and cancellation operations.
-- Requires A's approved active-role resolver, audit, and notification services.

create table public.b_lab_lookup_attempts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  staff_user_id uuid not null references public.profiles(id),
  laboratory_id uuid not null references public.laboratories(id),
  matched boolean not null
);
create index b_lab_lookup_attempts_recent
  on public.b_lab_lookup_attempts(staff_user_id, created_at desc) where not matched;

create table public.b_lab_verified_patients (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  staff_user_id uuid not null references public.profiles(id),
  laboratory_id uuid not null references public.laboratories(id),
  patient_id uuid not null references public.patients(id),
  consumed_at timestamptz
);
create index b_lab_verified_patients_recent
  on public.b_lab_verified_patients(staff_user_id, laboratory_id, patient_id, created_at desc)
  where consumed_at is null;

create table public.b_lab_security_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  staff_user_id uuid not null references public.profiles(id),
  laboratory_id uuid not null references public.laboratories(id),
  kind text not null check (kind = 'identity_lookup_limit'),
  window_started_at timestamptz not null,
  unique (staff_user_id, laboratory_id, kind, window_started_at)
);

alter table public.b_lab_lookup_attempts enable row level security;
alter table public.b_lab_verified_patients enable row level security;
alter table public.b_lab_security_events enable row level security;
revoke all on public.b_lab_lookup_attempts, public.b_lab_verified_patients,
  public.b_lab_security_events from public, anon, authenticated;
grant select, insert, update, delete on public.b_lab_lookup_attempts,
  public.b_lab_verified_patients, public.b_lab_security_events to service_role;

create or replace function public.b_require_active_lab_context()
returns uuid language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_context jsonb; v_lab uuid;
begin
  if auth.uid() is null then raise exception using errcode='28000', message='AUTH_REQUIRED'; end if;
  if to_regprocedure('public.resolve_active_role(public.user_role)') is null then
    raise exception using errcode='55000', message='ACTIVE_ROLE_CONTEXT_SERVICE_UNAVAILABLE';
  end if;
  execute 'select to_jsonb(public.resolve_active_role($1::public.user_role))'
    into v_context using 'lab_staff';
  if coalesce(v_context->>'role',v_context->>'active_role') is distinct from 'lab_staff'
     or coalesce(v_context->>'accountStatus',v_context->>'account_status') is distinct from 'active'
     or coalesce(v_context->>'ctxType',v_context->>'ctx_type') is distinct from 'laboratory' then
    raise exception using errcode='42501', message='ACTIVE_LAB_CONTEXT_REQUIRED';
  end if;
  begin
    v_lab := coalesce(v_context->>'ctxId',v_context->>'ctx_id')::uuid;
  exception when others then
    raise exception using errcode='42501', message='ACTIVE_LAB_CONTEXT_REQUIRED';
  end;
  if not exists (
    select 1 from public.role_assignments ra
    join public.profiles pr on pr.id=ra.user_id and pr.account_status='active'
    join public.laboratories l on l.id=ra.context_id
      and l.account_status='active' and l.verification_status='approved'
    where ra.user_id=auth.uid() and ra.role='lab_staff' and ra.status='active'
      and ra.context_type='laboratory' and ra.context_id=v_lab
  ) then raise exception using errcode='42501', message='ACTIVE_LAB_CONTEXT_REQUIRED'; end if;
  return v_lab;
end;
$$;
revoke all on function public.b_require_active_lab_context() from public, anon, authenticated;
grant execute on function public.b_require_active_lab_context() to authenticated;

create or replace function public.b_get_my_lab_workspace()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_lab uuid := public.b_require_active_lab_context(); v_name text;
begin
  select name into v_name from public.laboratories where id=v_lab
    and account_status='active' and verification_status='approved';
  if v_name is null then raise exception using errcode='42501', message='ACTIVE_LAB_CONTEXT_REQUIRED'; end if;
  -- The shared laboratory table has no location field; do not synthesize one.
  return jsonb_build_object('name',v_name,'location',null);
end;
$$;
revoke all on function public.b_get_my_lab_workspace() from public, anon;
grant execute on function public.b_get_my_lab_workspace() to authenticated;

create or replace function public.b_list_my_timeline_filter_options()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  with owned as (
    select * from public.b_medical_records
    where patient_id=public.b_my_patient_id() and status='active'
  ),
  doctors as (
    select author_user_id as id, coalesce(max(nullif(btrim(provider),'')),'Care team') as label
    from owned where record_source in ('hospital_verified','clinic_verified')
    group by author_user_id
  ), hospitals as (
    select org_id as id, coalesce(max(nullif(btrim(provider),'')),'Hospital') as label
    from owned where org_type='hospital' and org_id is not null group by org_id
  ), labs as (
    select org_id as id, coalesce(max(nullif(btrim(provider),'')),'Laboratory') as label
    from owned where org_type='laboratory' and org_id is not null group by org_id
  ), episodes as (
    select distinct episode_id as id from owned where episode_id is not null
  ), body_regions as (
    select distinct body_region as label from owned where nullif(btrim(body_region),'') is not null
  )
  select jsonb_build_object(
    'doctors',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',label) order by label) from doctors),'[]'::jsonb),
    'hospitals',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',label) order by label) from hospitals),'[]'::jsonb),
    'labs',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label',label) order by label) from labs),'[]'::jsonb),
    'episodes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'label','Care episode') order by id) from episodes),'[]'::jsonb),
    'bodyRegions',coalesce((select jsonb_agg(label order by label) from body_regions),'[]'::jsonb)
  )
$$;
revoke all on function public.b_list_my_timeline_filter_options() from public, anon;
grant execute on function public.b_list_my_timeline_filter_options() to authenticated;

create or replace function public.b_lab_verify_patient(p_carelink_id text, p_confirmation text)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_lab uuid := public.b_require_active_lab_context();
  v_patient uuid; v_name text; v_dob date; v_confirmed date; v_failures integer;
  v_window timestamptz := date_trunc('hour', now());
begin
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode='55000', message='AUDIT_SERVICE_UNAVAILABLE';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  select count(*)::integer into v_failures from public.b_lab_lookup_attempts
    where staff_user_id=auth.uid() and created_at > now()-interval '1 hour' and not matched;
  if v_failures >= 5 then raise exception using errcode='55000', message='RATE_LIMITED'; end if;

  begin
    if p_confirmation ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then v_confirmed := p_confirmation::date; end if;
  exception when others then v_confirmed := null;
  end;
  select p.id, pr.full_name, d.date_of_birth into v_patient, v_name, v_dob
  from public.patients p
  join public.profiles pr on pr.id=p.user_id and pr.account_status='active'
  join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient'
    and ra.status='active' and ra.context_type is null and ra.context_id is null
  join public.b_patient_details d on d.patient_id=p.id
  where upper(p.carelink_id)=upper(btrim(coalesce(p_carelink_id,'')))
    and d.date_of_birth=v_confirmed;

  insert into public.b_lab_lookup_attempts(staff_user_id,laboratory_id,matched)
    values(auth.uid(),v_lab,v_patient is not null);
  if v_patient is null then
    execute 'select public.log_audit($1,$2,$3,$4)'
      using 'lab.identity_match_failed','laboratory',v_lab,'{}'::jsonb;
    select count(*)::integer into v_failures from public.b_lab_lookup_attempts
      where staff_user_id=auth.uid() and created_at > now()-interval '1 hour' and not matched;
    if v_failures >= 5 then
      insert into public.b_lab_security_events(staff_user_id,laboratory_id,kind,window_started_at)
        values(auth.uid(),v_lab,'identity_lookup_limit',v_window) on conflict do nothing;
    end if;
    return jsonb_build_object('matched',false,'error','IDENTITY_MISMATCH');
  end if;

  insert into public.b_lab_verified_patients(staff_user_id,laboratory_id,patient_id)
    values(auth.uid(),v_lab,v_patient);
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'lab.identity_verified','patient',v_patient,'{}'::jsonb;
  return jsonb_build_object(
    'matched',true,
    'maskedName',split_part(v_name,' ',1) || case when position(' ' in btrim(v_name)) > 0
      then ' ' || left(split_part(btrim(v_name),' ',-1),1) || '.' else '' end,
    'age',extract(year from age(current_date,v_dob))::integer
  );
end;
$$;
revoke all on function public.b_lab_verify_patient(text,text) from public, anon;
grant execute on function public.b_lab_verify_patient(text,text) to authenticated;

create or replace function public.b_get_my_lab_submission_context(
  p_carelink_id text, p_test_name text, p_test_date date, p_duplicate_confirmed boolean default false
)
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_lab uuid := public.b_require_active_lab_context(); v_patient uuid;
  v_declined boolean; v_duplicate boolean; v_rate_limited boolean;
begin
  select patient_id into v_patient from public.b_lab_verified_patients
    where staff_user_id=auth.uid() and laboratory_id=v_lab and consumed_at is null
      and created_at > now()-interval '5 minutes'
      and patient_id in (select id from public.patients
        where upper(carelink_id)=upper(btrim(coalesce(p_carelink_id,''))))
    order by created_at desc limit 1;
  if v_patient is null then raise exception using errcode='42501', message='PATIENT_IDENTITY_CONFIRMATION_REQUIRED'; end if;
  if nullif(btrim(p_test_name),'') is null then raise exception using errcode='22023', message='INVALID_LAB_SUBMISSION'; end if;
  select count(*) >= 30 into v_rate_limited from public.b_report_submissions
    where laboratory_id=v_lab and submitted_at>now()-interval '1 hour';
  if v_rate_limited then raise exception using errcode='55000', message='RATE_LIMITED'; end if;
  select exists(select 1 from public.b_report_submissions s where s.patient_id=v_patient
      and s.laboratory_id=v_lab and s.status='declined' and s.test_date=p_test_date
      and lower(regexp_replace(btrim(s.test_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(p_test_name),'[[:space:]]+',' ','g')))
    into v_declined;
  if v_declined then raise exception using errcode='55000', message='SUBMISSION_ALREADY_DECIDED'; end if;
  select exists(select 1 from public.b_report_submissions s where s.patient_id=v_patient
      and s.laboratory_id=v_lab and s.submitted_at>now()-interval '24 hours' and s.test_date=p_test_date
      and lower(regexp_replace(btrim(s.test_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(p_test_name),'[[:space:]]+',' ','g')))
    into v_duplicate;
  if v_duplicate and not p_duplicate_confirmed then return jsonb_build_object('duplicate',true); end if;
  return jsonb_build_object('patientId',v_patient,'laboratoryId',v_lab,'staffUserId',auth.uid());
end;
$$;
revoke all on function public.b_get_my_lab_submission_context(text,text,date,boolean) from public, anon;
grant execute on function public.b_get_my_lab_submission_context(text,text,date,boolean) to authenticated;

create or replace function public.b_create_lab_submission(
  p_staff_user_id uuid, p_laboratory_id uuid, p_patient_id uuid,
  p_test_name text, p_test_date date, p_record_type text, p_notes text,
  p_object_path text, p_file_mime text, p_file_bytes bigint, p_file_sha256 text,
  p_duplicate_confirmed boolean default false
)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_id uuid; v_existing_declined boolean; v_duplicate boolean; v_lab_name text;
begin
  if auth.role() <> 'service_role' then raise exception using errcode='42501', message='TRUSTED_LAB_HANDLER_REQUIRED'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode='55000', message='AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;
  if nullif(btrim(p_test_name),'') is null or p_record_type not in ('lab','imaging')
     or p_file_mime not in ('application/pdf','image/jpeg','image/png')
     or p_file_bytes not between 1 and 10485760 or p_file_sha256 !~ '^[0-9a-f]{64}$'
     or p_object_path not like p_patient_id::text || '/%' or position('..' in p_object_path)>0 then
    raise exception using errcode='22023', message='INVALID_LAB_SUBMISSION';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_laboratory_id::text, 0));
  if not exists (
    select 1 from public.b_lab_verified_patients v
    join public.patients p on p.id=v.patient_id
    join public.profiles staff on staff.id=v.staff_user_id and staff.account_status='active'
    join public.role_assignments ra on ra.user_id=v.staff_user_id and ra.role='lab_staff'
      and ra.status='active' and ra.context_type='laboratory' and ra.context_id=v.laboratory_id
    join public.laboratories l on l.id=v.laboratory_id and l.account_status='active' and l.verification_status='approved'
    where v.staff_user_id=p_staff_user_id and v.laboratory_id=p_laboratory_id
      and v.patient_id=p_patient_id and v.consumed_at is null and v.created_at>now()-interval '5 minutes'
  ) then raise exception using errcode='42501', message='PATIENT_IDENTITY_CONFIRMATION_REQUIRED'; end if;
  if (select count(*) from public.b_report_submissions
      where laboratory_id=p_laboratory_id and submitted_at>now()-interval '1 hour') >= 30 then
    raise exception using errcode='55000', message='RATE_LIMITED';
  end if;
  select exists(select 1 from public.b_report_submissions s where s.patient_id=p_patient_id
      and s.laboratory_id=p_laboratory_id and s.status='declined'
      and lower(regexp_replace(btrim(s.test_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(p_test_name),'[[:space:]]+',' ','g'))
      and s.test_date=p_test_date) into v_existing_declined;
  if v_existing_declined then raise exception using errcode='55000', message='SUBMISSION_ALREADY_DECIDED'; end if;
  select exists(select 1 from public.b_report_submissions s where s.patient_id=p_patient_id
      and s.laboratory_id=p_laboratory_id and s.submitted_at>now()-interval '24 hours'
      and s.test_date=p_test_date
      and lower(regexp_replace(btrim(s.test_name),'[[:space:]]+',' ','g'))=lower(regexp_replace(btrim(p_test_name),'[[:space:]]+',' ','g')))
    into v_duplicate;
  if v_duplicate and not p_duplicate_confirmed then return jsonb_build_object('duplicate',true); end if;

  select name into v_lab_name from public.laboratories where id=p_laboratory_id
    and account_status='active' and verification_status='approved';
  if v_lab_name is null then raise exception using errcode='42501', message='ACTIVE_LAB_CONTEXT_REQUIRED'; end if;
  insert into public.b_report_submissions(patient_id,laboratory_id,submitted_by,record_type,
    test_name,test_date,notes,object_path,file_mime,file_bytes,file_sha256)
  values(p_patient_id,p_laboratory_id,p_staff_user_id,p_record_type,btrim(p_test_name),p_test_date,
    nullif(btrim(coalesce(p_notes,'')),''),p_object_path,p_file_mime,p_file_bytes,p_file_sha256)
  returning id into v_id;
  insert into public.b_record_attachments(submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(v_id,p_object_path,p_file_mime,p_file_bytes,p_file_sha256);
  update public.b_lab_verified_patients set consumed_at=now()
    where staff_user_id=p_staff_user_id and laboratory_id=p_laboratory_id and patient_id=p_patient_id
      and consumed_at is null and created_at>now()-interval '5 minutes';
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'lab.submitted','lab_submission',v_id,jsonb_build_object('laboratory_id',p_laboratory_id);
  execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
    using (select user_id from public.patients where id=p_patient_id), 'lab_report_pending',
      'A new laboratory report is waiting',
      'A new report from ' || v_lab_name || ' is waiting for your decision.',
      'lab_submission',v_id,'b:lab-submitted:' || v_id::text;
  return jsonb_build_object('id',v_id,'status','pending_patient','submittedAt',now());
end;
$$;
revoke all on function public.b_create_lab_submission(uuid,uuid,uuid,text,date,text,text,text,text,bigint,text,boolean)
  from public, anon, authenticated;
grant execute on function public.b_create_lab_submission(uuid,uuid,uuid,text,date,text,text,text,text,bigint,text,boolean)
  to service_role;

create or replace function public.b_list_my_lab_inbox()
returns jsonb language sql stable security definer
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'patientId',s.patient_id,'carelinkId',p.carelink_id,'title',s.test_name,
    'testName',s.test_name,'type',s.record_type,'testDate',s.test_date,'labName',l.name,
    'notes',coalesce(s.notes,''),'fileName','','status',s.status,
    'submittedAt',s.submitted_at,'decidedAt',s.decided_at
  ) order by s.submitted_at desc),'[]'::jsonb)
  from public.b_report_submissions s
  join public.patients p on p.id=s.patient_id
  join public.laboratories l on l.id=s.laboratory_id
  where s.patient_id=public.b_my_patient_id() and s.status='pending_patient'
    and s.expires_at>now()
$$;
revoke all on function public.b_list_my_lab_inbox() from public, anon;
grant execute on function public.b_list_my_lab_inbox() to authenticated;

create or replace function public.b_list_my_lab_submissions()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_lab uuid := public.b_require_active_lab_context(); v_items jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'patientId',s.patient_id,'carelinkId',p.carelink_id,'title',s.test_name,
    'testName',s.test_name,'type',s.record_type,'testDate',s.test_date,'labName',l.name,
    'notes',coalesce(s.notes,''),'fileName','','status',s.status,
    'submittedAt',s.submitted_at,'decidedAt',s.decided_at
  ) order by s.submitted_at desc),'[]'::jsonb) into v_items
  from public.b_report_submissions s
  join public.patients p on p.id=s.patient_id
  join public.laboratories l on l.id=s.laboratory_id
  where s.laboratory_id=v_lab;
  return v_items;
end;
$$;
revoke all on function public.b_list_my_lab_submissions() from public, anon;
grant execute on function public.b_list_my_lab_submissions() to authenticated;

create or replace function public.b_cancel_my_lab_submission(p_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_lab uuid := public.b_require_active_lab_context(); v_patient_user uuid;
begin
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode='55000', message='AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;
  update public.b_report_submissions set status='cancelled',decided_at=now(),purge_after=now(),updated_at=now()
    where id=p_id and laboratory_id=v_lab and status='pending_patient'
      and expires_at>now() returning patient_id into v_patient_user;
  if v_patient_user is null then
    raise exception using errcode='42501', message='SUBMISSION_NOT_PENDING_OR_FORBIDDEN';
  end if;
  select user_id into v_patient_user from public.patients where id=v_patient_user;
  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'lab.cancelled','lab_submission',p_id,'{}'::jsonb;
  execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
    using v_patient_user,'lab_report_cancelled','A laboratory report was cancelled',
      'A pending laboratory report was cancelled before your decision.',
      'lab_submission',p_id,'b:lab-cancelled:' || p_id::text;
end;
$$;
revoke all on function public.b_cancel_my_lab_submission(uuid) from public, anon;
grant execute on function public.b_cancel_my_lab_submission(uuid) to authenticated;
