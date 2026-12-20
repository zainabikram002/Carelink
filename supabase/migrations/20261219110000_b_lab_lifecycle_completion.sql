-- Correct B lab decision visibility/notifications and expose patient-scoped
-- pending attachment metadata without exposing storage paths or file hashes.

create or replace function public.b_get_my_attachment_path(p_attachment_id uuid)
returns text language sql stable security definer
set search_path = pg_catalog, public
as $$
  select a.object_path
  from public.b_record_attachments a
  where a.id = p_attachment_id
    and (
      exists (
        select 1 from public.b_medical_records r
        where r.id = a.record_id and r.patient_id = public.b_my_patient_id()
          and r.status = 'active'
      )
      or exists (
        select 1 from public.b_report_submissions s
        where s.id = a.submission_id and s.patient_id = public.b_my_patient_id()
          and s.status = 'pending_patient' and s.expires_at > now()
          and s.purge_completed_at is null
      )
    )
$$;
revoke all on function public.b_get_my_attachment_path(uuid) from public, anon;
grant execute on function public.b_get_my_attachment_path(uuid) to authenticated;

create or replace function public.b_list_my_lab_inbox()
returns jsonb language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v_patient_id uuid := public.b_my_patient_id(); v_items jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'patientId',s.patient_id,'carelinkId',p.carelink_id,'title',s.test_name,
    'testName',s.test_name,'type',s.record_type,'testDate',s.test_date,'labName',l.name,
    'notes',coalesce(s.notes,''),'fileName','','status',s.status,
    'submittedAt',s.submitted_at,'decidedAt',s.decided_at,
    'attachments',coalesce((
      select jsonb_agg(jsonb_build_object('id',a.id,'mimeType',a.file_mime,'fileBytes',a.file_bytes)
        order by a.created_at,a.id)
      from public.b_record_attachments a where a.submission_id=s.id
    ),'[]'::jsonb)
  ) order by s.submitted_at desc),'[]'::jsonb) into v_items
  from public.b_report_submissions s
  join public.patients p on p.id=s.patient_id
  join public.laboratories l on l.id=s.laboratory_id
  where s.patient_id=v_patient_id and s.status='pending_patient' and s.expires_at>now();
  return v_items;
end;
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
    'id',s.id,'carelinkId',p.carelink_id,'title',s.test_name,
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

create or replace function public.b_decide_lab_submission(p_id uuid, p_decision text, p_reason text default null)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_patient_id uuid := public.b_my_patient_id();
  v_submission public.b_report_submissions%rowtype;
  v_record_id uuid;
  v_lab_user uuid;
  v_result jsonb;
begin
  if p_decision not in ('accept','decline') then
    raise exception using errcode='22023', message='INVALID_DECISION';
  end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode='55000', message='AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;

  select s.* into v_submission
  from public.b_report_submissions s
  join public.patients p on p.id=s.patient_id
  join public.profiles pr on pr.id=p.user_id and pr.account_status='active'
  join public.role_assignments patient_role on patient_role.user_id=p.user_id
    and patient_role.role='patient' and patient_role.status='active'
    and patient_role.context_type is null and patient_role.context_id is null
  where s.id=p_id and s.patient_id=v_patient_id and p.user_id=auth.uid()
  for update of s;
  if not found then raise exception using errcode='42501', message='SUBMISSION_NOT_FOUND_OR_FORBIDDEN'; end if;
  if v_submission.status <> 'pending_patient' or v_submission.expires_at <= now() then
    raise exception using errcode='55000', message='SUBMISSION_NOT_PENDING';
  end if;

  if p_decision='accept' then
    insert into public.b_medical_records
      (patient_id,record_type,record_source,review_status,visibility,event_date,title,provider,payload,
       author_user_id,org_type,org_id)
    values
      (v_submission.patient_id,v_submission.record_type,'lab_submitted',null,'private_until_shared',
       v_submission.test_date::timestamptz,v_submission.test_name,'',
       jsonb_build_object('notes',coalesce(v_submission.notes,''),'submissionId',v_submission.id),
       auth.uid(),'laboratory',v_submission.laboratory_id)
    returning id into v_record_id;
    update public.b_report_submissions set status='accepted',medical_record_id=v_record_id,
      decided_at=now(),decision_reason=null where id=p_id returning * into v_submission;
    update public.b_record_attachments set record_id=v_record_id,submission_id=null
      where submission_id=p_id;
  else
    update public.b_report_submissions set status='declined',decided_at=now(),
      decision_reason=left(coalesce(p_reason,''),500),purge_after=now()+interval '24 hours'
      where id=p_id returning * into v_submission;
  end if;

  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.report_'||p_decision,'lab_submission',p_id,
      jsonb_build_object('status',v_submission.status,'record_id',v_record_id);
  execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
    using auth.uid(),'lab_report_decision','Your report decision was saved',
      case when p_decision='accept' then 'The report is now available in your private timeline.'
        else 'The declined report will not appear in your timeline.' end,
      'lab_submission',p_id,'b:patient-decision:'||p_id::text;
  for v_lab_user in
    select ra.user_id from public.role_assignments ra
    join public.profiles pr on pr.id=ra.user_id and pr.account_status='active'
    join public.laboratories l on l.id=ra.context_id
      and l.account_status='active' and l.verification_status='approved'
    where ra.role='lab_staff' and ra.context_type='laboratory'
      and ra.context_id=v_submission.laboratory_id and ra.status='active'
    order by ra.user_id
  loop
    execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
      using v_lab_user,'lab_report_decision',
        case when p_decision='accept' then 'Report accepted' else 'Report declined' end,
        case when p_decision='accept' then 'The patient accepted the submitted report.'
          else 'The patient declined the submitted report.' end,
        'lab_submission',p_id,'b:decision:'||p_id::text;
  end loop;
  v_result:=jsonb_build_object('id',v_submission.id,'status',v_submission.status,
    'submittedAt',v_submission.submitted_at,'purgeAfter',v_submission.purge_after);
  return v_result;
end;
$$;
revoke all on function public.b_decide_lab_submission(uuid,text,text) from public, anon;
grant execute on function public.b_decide_lab_submission(uuid,text,text) to authenticated;

create or replace function public.b_expire_lab_submissions()
returns integer language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_count integer:=0; v_row record; v_lab_user uuid;
begin
  if auth.role()<>'service_role' then
    raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED';
  end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode='55000',message='AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;
  for v_row in
    select s.id,s.laboratory_id,p.user_id from public.b_report_submissions s
    join public.patients p on p.id=s.patient_id
    where s.status='pending_patient' and s.expires_at<=now()
    order by s.expires_at for update of s skip locked
  loop
    update public.b_report_submissions set status='expired',decided_at=now(),purge_after=now()
      where id=v_row.id;
    execute 'select public.log_audit($1,$2,$3,$4)'
      using 'system.expire','lab_submission',v_row.id,'{}'::jsonb;
    execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
      using v_row.user_id,'lab_report_expired','Report expired',
        'The pending report expired and its private attachment will be removed.',
        'lab_submission',v_row.id,'b:expired:'||v_row.id::text;
    for v_lab_user in
      select ra.user_id from public.role_assignments ra
      join public.profiles pr on pr.id=ra.user_id and pr.account_status='active'
      join public.laboratories l on l.id=ra.context_id
        and l.account_status='active' and l.verification_status='approved'
      where ra.role='lab_staff' and ra.status='active' and ra.context_type='laboratory'
        and ra.context_id=v_row.laboratory_id order by ra.user_id
    loop
      execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)'
        using v_lab_user,'lab_report_expired','Report expired',
          'The patient response window ended; the report attachment will be removed.',
          'lab_submission',v_row.id,'b:expired-lab:'||v_row.id::text||':'||v_lab_user::text;
    end loop;
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.b_expire_lab_submissions() from public, anon, authenticated;
grant execute on function public.b_expire_lab_submissions() to service_role;
