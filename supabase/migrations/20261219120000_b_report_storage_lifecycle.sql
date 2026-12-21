-- B-owned private report storage lifecycle. Apply after 20261219110000.
-- Storage calls stay in trusted Edge Functions; RPCs only reserve/finalize metadata.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values
  ('quarantine', 'quarantine', false, 10485760, array['application/pdf','image/jpeg','image/png']),
  ('medical-files', 'medical-files', false, 10485760, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public=false, file_size_limit=10485760,
  allowed_mime_types=array['application/pdf','image/jpeg','image/png'];

alter table public.b_report_submissions
  add column if not exists storage_bucket text not null default 'b-private-reports',
  add column if not exists storage_state text not null default 'quarantined',
  add column if not exists storage_move_token uuid,
  add column if not exists storage_move_started_at timestamptz,
  add column if not exists source_storage_bucket text not null default 'b-private-reports',
  add column if not exists source_cleanup_pending boolean not null default false;
alter table public.b_report_submissions
  add constraint b_report_storage_bucket_check
    check (storage_bucket in ('b-private-reports','quarantine','medical-files')),
  add constraint b_report_storage_state_check
    check (storage_state in ('quarantined','moving','medical_files','purged')),
  add constraint b_report_source_bucket_check
    check (source_storage_bucket in ('b-private-reports','quarantine','medical-files'));

alter table public.b_record_attachments
  add column if not exists storage_bucket text not null default 'b-private-reports';
alter table public.b_record_attachments
  add constraint b_attachment_storage_bucket_check
    check (storage_bucket in ('b-private-reports','quarantine','medical-files'));

update public.b_record_attachments a set storage_bucket=s.storage_bucket
from public.b_report_submissions s where a.submission_id=s.id;

create or replace function public.b_set_lab_submission_storage_bucket()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  new.storage_bucket := 'quarantine';
  new.source_storage_bucket := 'quarantine';
  new.storage_state := 'quarantined';
  return new;
end;
$$;
create trigger b_lab_submission_storage_bucket
before insert on public.b_report_submissions
for each row execute function public.b_set_lab_submission_storage_bucket();

create or replace function public.b_set_submission_attachment_bucket()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  if new.submission_id is not null then
    select s.storage_bucket into new.storage_bucket
    from public.b_report_submissions s where s.id=new.submission_id;
    if new.storage_bucket is null then raise exception using errcode='23503',message='SUBMISSION_NOT_FOUND'; end if;
  end if;
  return new;
end;
$$;
create trigger b_submission_attachment_storage_bucket
before insert or update of submission_id on public.b_record_attachments
for each row execute function public.b_set_submission_attachment_bucket();

-- A temporary service-only reservation prevents concurrent accept/decline and
-- makes the external Storage copy recoverable if an Edge invocation is interrupted.
create or replace function public.b_begin_lab_acceptance(p_id uuid,p_patient_user_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_submission public.b_report_submissions%rowtype; v_attachment public.b_record_attachments%rowtype;
  v_patient_id uuid; v_token uuid;
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  select p.id into v_patient_id from public.patients p
    join public.profiles pr on pr.id=p.user_id and pr.account_status='active'
    join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient' and ra.status='active'
      and ra.context_type is null and ra.context_id is null
    where p.user_id=p_patient_user_id;
  if v_patient_id is null then raise exception using errcode='42501',message='ACTIVE_PATIENT_REQUIRED'; end if;
  select * into v_submission from public.b_report_submissions where id=p_id and patient_id=v_patient_id for update;
  if not found then raise exception using errcode='42501',message='SUBMISSION_NOT_FOUND_OR_FORBIDDEN'; end if;
  if v_submission.status='accepted' then
    return jsonb_build_object('alreadyAccepted',true,'status','accepted');
  end if;
  if v_submission.status<>'pending_patient' or v_submission.expires_at<=now() then
    raise exception using errcode='55000',message='SUBMISSION_NOT_PENDING';
  end if;
  if v_submission.storage_state='moving' and v_submission.storage_move_started_at>now()-interval '10 minutes' then
    raise exception using errcode='55000',message='ACCEPTANCE_IN_PROGRESS';
  end if;
  select * into v_attachment from public.b_record_attachments where submission_id=p_id for update;
  if not found or v_attachment.storage_bucket<>v_submission.storage_bucket then
    raise exception using errcode='55000',message='ATTACHMENT_METADATA_INVALID';
  end if;
  v_token:=gen_random_uuid();
  update public.b_report_submissions set storage_state='moving',storage_move_token=v_token,
    storage_move_started_at=now(),updated_at=now() where id=p_id;
  return jsonb_build_object('alreadyAccepted',false,'token',v_token,'patientId',v_patient_id,
    'path',v_attachment.object_path,'sourceBucket',v_attachment.storage_bucket,
    'mimeType',v_attachment.file_mime,'fileBytes',v_attachment.file_bytes,'sha256',v_attachment.file_sha256);
end;
$$;
revoke all on function public.b_begin_lab_acceptance(uuid,uuid) from public,anon,authenticated;
grant execute on function public.b_begin_lab_acceptance(uuid,uuid) to service_role;

create or replace function public.b_abort_lab_acceptance(p_id uuid,p_token uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  update public.b_report_submissions set storage_state='quarantined',storage_move_token=null,
    storage_move_started_at=null,updated_at=now()
  where id=p_id and status='pending_patient' and storage_state='moving' and storage_move_token=p_token;
end;
$$;
revoke all on function public.b_abort_lab_acceptance(uuid,uuid) from public,anon,authenticated;
grant execute on function public.b_abort_lab_acceptance(uuid,uuid) to service_role;

create or replace function public.b_finalize_lab_acceptance(p_id uuid,p_token uuid,p_patient_user_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_submission public.b_report_submissions%rowtype; v_record_id uuid; v_patient_id uuid; v_lab_user uuid;
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode='55000',message='AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;
  select p.id into v_patient_id from public.patients p
    join public.profiles pr on pr.id=p.user_id and pr.account_status='active'
    join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient' and ra.status='active'
      and ra.context_type is null and ra.context_id is null
    where p.user_id=p_patient_user_id;
  if v_patient_id is null then raise exception using errcode='42501',message='ACTIVE_PATIENT_REQUIRED'; end if;
  select * into v_submission from public.b_report_submissions where id=p_id and patient_id=v_patient_id for update;
  if not found then raise exception using errcode='42501',message='SUBMISSION_NOT_FOUND_OR_FORBIDDEN'; end if;
  if v_submission.status='accepted' then
    return jsonb_build_object('id',v_submission.id,'status','accepted','submittedAt',v_submission.submitted_at);
  end if;
  if v_submission.status<>'pending_patient' or v_submission.storage_state<>'moving'
     or v_submission.storage_move_token is distinct from p_token then
    raise exception using errcode='55000',message='ACCEPTANCE_RESERVATION_EXPIRED';
  end if;
  select a.object_path into strict v_submission.object_path from public.b_record_attachments a
    where a.submission_id=p_id and a.storage_bucket=v_submission.storage_bucket;
  insert into public.b_medical_records(patient_id,record_type,record_source,review_status,visibility,
    event_date,title,provider,payload,author_user_id,org_type,org_id)
  values(v_patient_id,v_submission.record_type,'lab_submitted',null,'private_until_shared',
    v_submission.test_date::timestamptz,v_submission.test_name,'',
    jsonb_build_object('notes',coalesce(v_submission.notes,''),'submissionId',v_submission.id),
    p_patient_user_id,'laboratory',v_submission.laboratory_id) returning id into v_record_id;
  update public.b_record_attachments set record_id=v_record_id,submission_id=null,storage_bucket='medical-files'
    where submission_id=p_id;
  update public.b_report_submissions set status='accepted',medical_record_id=v_record_id,decided_at=now(),
    storage_bucket='medical-files',storage_state='medical_files',storage_move_token=null,
    storage_move_started_at=null,source_cleanup_pending=true,updated_at=now() where id=p_id returning * into v_submission;
  execute 'select public.log_audit($1,$2,$3,$4)' using 'patient.report_accept','lab_submission',p_id,
    jsonb_build_object('record_id',v_record_id,'storage_bucket','medical-files');
  execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)' using p_patient_user_id,'lab_report_decision',
    'Your report was accepted','The report is now available in your private timeline.',
    'lab_submission',p_id,'b:patient-decision:'||p_id::text;
  for v_lab_user in
    select ra.user_id from public.role_assignments ra join public.profiles pr on pr.id=ra.user_id and pr.account_status='active'
    join public.laboratories l on l.id=ra.context_id and l.account_status='active' and l.verification_status='approved'
    where ra.role='lab_staff' and ra.context_type='laboratory' and ra.context_id=v_submission.laboratory_id and ra.status='active'
    order by ra.user_id
  loop
    execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)' using v_lab_user,'lab_report_decision',
      'Report accepted','The patient accepted the submitted report.','lab_submission',p_id,
      'b:decision:'||p_id::text;
  end loop;
  return jsonb_build_object('id',v_submission.id,'status','accepted','submittedAt',v_submission.submitted_at);
end;
$$;
revoke all on function public.b_finalize_lab_acceptance(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.b_finalize_lab_acceptance(uuid,uuid,uuid) to service_role;

-- Keep the approved patient RPC for rejection; acceptance must pass through the
-- storage orchestrator so clients cannot create a record without moving its file.
create or replace function public.b_decide_lab_submission(p_id uuid,p_decision text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare v_patient_id uuid:=public.b_my_patient_id(); v_submission public.b_report_submissions%rowtype;
  v_patient_user uuid; v_lab_user uuid;
begin
  if p_decision not in ('accept','decline') then raise exception using errcode='22023',message='INVALID_DECISION'; end if;
  if p_decision='accept' then raise exception using errcode='55000',message='USE_LAB_STORAGE_ORCHESTRATOR'; end if;
  if length(btrim(coalesce(p_reason,''))) not between 5 and 500 then
    raise exception using errcode='22023',message='DECISION_REASON_REQUIRED';
  end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception using errcode='55000',message='AUDIT_OR_NOTIFICATION_SERVICE_UNAVAILABLE';
  end if;
  select s.* into v_submission from public.b_report_submissions s join public.patients p on p.id=s.patient_id
    join public.profiles pr on pr.id=p.user_id and pr.account_status='active'
    join public.role_assignments ra on ra.user_id=p.user_id and ra.role='patient' and ra.status='active'
      and ra.context_type is null and ra.context_id is null
    where s.id=p_id and s.patient_id=v_patient_id and p.user_id=auth.uid() for update of s;
  if not found then raise exception using errcode='42501',message='SUBMISSION_NOT_FOUND_OR_FORBIDDEN'; end if;
  if v_submission.status<>'pending_patient' or v_submission.expires_at<=now()
     or v_submission.storage_state<>'quarantined' then
    raise exception using errcode='55000',message='SUBMISSION_NOT_PENDING';
  end if;
  update public.b_report_submissions set status='declined',decided_at=now(),
    decision_reason=left(btrim(p_reason),500),purge_after=now()+interval '24 hours',updated_at=now()
    where id=p_id returning * into v_submission;
  select user_id into v_patient_user from public.patients where id=v_submission.patient_id;
  execute 'select public.log_audit($1,$2,$3,$4)' using 'patient.report_decline','lab_submission',p_id,'{}'::jsonb;
  execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)' using v_patient_user,'lab_report_decision',
    'Your report was declined','The report will not appear in your timeline.',
    'lab_submission',p_id,'b:patient-decision:'||p_id::text;
  for v_lab_user in
    select ra.user_id from public.role_assignments ra join public.profiles pr on pr.id=ra.user_id and pr.account_status='active'
    join public.laboratories l on l.id=ra.context_id and l.account_status='active' and l.verification_status='approved'
    where ra.role='lab_staff' and ra.context_type='laboratory' and ra.context_id=v_submission.laboratory_id and ra.status='active'
    order by ra.user_id
  loop
    execute 'select public.notify($1,$2,$3,$4,$5,$6,$7)' using v_lab_user,'lab_report_decision',
      'Report declined','The patient declined the submitted report.','lab_submission',p_id,
      'b:decision:'||p_id::text;
  end loop;
  return jsonb_build_object('id',p_id,'status','declined','submittedAt',v_submission.submitted_at,
    'purgeAfter',v_submission.purge_after);
end;
$$;
revoke all on function public.b_decide_lab_submission(uuid,text,text) from public,anon;
grant execute on function public.b_decide_lab_submission(uuid,text,text) to authenticated;

create or replace function public.b_get_my_attachment_location(p_attachment_id uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog,public as $$
  select jsonb_build_object('path',a.object_path,'bucket',a.storage_bucket)
  from public.b_record_attachments a
  where a.id=p_attachment_id and (
    exists(select 1 from public.b_medical_records r where r.id=a.record_id
      and r.patient_id=public.b_my_patient_id() and r.status='active' and a.storage_bucket in ('medical-files','b-private-reports'))
    or exists(select 1 from public.b_report_submissions s where s.id=a.submission_id
      and s.patient_id=public.b_my_patient_id() and s.status='pending_patient' and s.expires_at>now()
      and s.storage_state='quarantined' and s.purge_completed_at is null)
  )
$$;
revoke all on function public.b_get_my_attachment_location(uuid) from public,anon;
grant execute on function public.b_get_my_attachment_location(uuid) to authenticated;

-- PostgreSQL cannot use CREATE OR REPLACE to change a table-returning function's
-- OUT row type. This migration follows the initial two-column definition. Drop
-- without CASCADE so any unreviewed SQL dependency stops the migration safely;
-- the Edge Function consumer calls the same zero-argument function by name.
drop function public.b_reports_due_for_purge();
create function public.b_reports_due_for_purge()
returns table(id uuid,object_path text,storage_bucket text,action text)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  return query
  select s.id,s.object_path,s.storage_bucket,'purge'::text
    from public.b_report_submissions s where s.status in ('declined','expired','cancelled','failed')
      and s.purge_after is not null and s.purge_after<=now() and s.purge_completed_at is null
  union all
  select s.id,a.object_path,'medical-files'::text,'rollback_move'::text
    from public.b_report_submissions s join public.b_record_attachments a on a.submission_id=s.id
    where s.status='pending_patient' and s.storage_state='moving'
      and s.storage_move_started_at<=now()-interval '10 minutes'
  union all
  select s.id,s.object_path,s.source_storage_bucket,'cleanup_source'::text
    from public.b_report_submissions s where s.status='accepted' and s.source_cleanup_pending
  order by 1 limit 100;
end;
$$;
revoke all on function public.b_reports_due_for_purge() from public,anon,authenticated;
grant execute on function public.b_reports_due_for_purge() to service_role;

create or replace function public.b_mark_report_purged(p_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode='55000',message='AUDIT_SERVICE_UNAVAILABLE';
  end if;
  update public.b_report_submissions set purge_completed_at=now(),storage_state='purged',updated_at=now()
    where id=p_id and status in ('declined','expired','cancelled','failed')
      and purge_after<=now() and purge_completed_at is null;
  if not found then return; end if;
  execute 'select public.log_audit($1,$2,$3,$4)' using 'system.report_purge','lab_submission',p_id,'{}'::jsonb;
end;
$$;
revoke all on function public.b_mark_report_purged(uuid) from public,anon,authenticated;
grant execute on function public.b_mark_report_purged(uuid) to service_role;

create or replace function public.b_mark_lab_move_recovered(p_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  update public.b_report_submissions set storage_state='quarantined',storage_move_token=null,
    storage_move_started_at=null,updated_at=now()
    where id=p_id and status='pending_patient' and storage_state='moving'
      and storage_move_started_at<=now()-interval '10 minutes';
end;
$$;
revoke all on function public.b_mark_lab_move_recovered(uuid) from public,anon,authenticated;
grant execute on function public.b_mark_lab_move_recovered(uuid) to service_role;

create or replace function public.b_mark_lab_source_cleaned(p_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if auth.role()<>'service_role' then raise exception using errcode='42501',message='SERVICE_ROLE_REQUIRED'; end if;
  update public.b_report_submissions set source_cleanup_pending=false,updated_at=now()
    where id=p_id and status='accepted' and source_cleanup_pending;
end;
$$;
revoke all on function public.b_mark_lab_source_cleaned(uuid) from public,anon,authenticated;
grant execute on function public.b_mark_lab_source_cleaned(uuid) to service_role;
