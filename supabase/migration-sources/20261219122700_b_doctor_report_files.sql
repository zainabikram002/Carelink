-- B-owned clinician file authorization. Apply after B's 122000 clinical
-- bridges and A's 122500 chart invalidation migration, after contract approval.
begin;

do $b_require_clinical_context$
begin
  if to_regprocedure('public.c_clinical_context(uuid,text)') is null
     or to_regprocedure('public.c_clinical_report_target(uuid)') is null
     or to_regprocedure('carelink_private.b_doctor_clinical_context(uuid,uuid,uuid,text)') is null then
    raise exception 'Approved A/C clinical authorization bridges are required';
  end if;
end;
$b_require_clinical_context$;

-- Return only attachment metadata for an active, shared, accepted report and
-- a currently authorized appointment. Client-supplied scope is compared with
-- A's server-derived scope; it never grants access by itself.
create function public.b_list_authorized_report_attachments(
  p_patient_id uuid,p_session_id uuid,p_workplace_id uuid,p_record_id uuid
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_files$
declare r public.b_medical_records%rowtype; a jsonb; target jsonb; deadline timestamptz;
begin
  select * into r from public.b_medical_records where id=p_record_id;
  if not found or r.patient_id<>p_patient_id or r.status<>'active' or r.visibility<>'shared'
     or r.record_type not in ('lab','imaging') then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  a:=public.c_clinical_context(p_patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(p_patient_id,p_session_id,p_workplace_id,'report_read');
  if a->>'sessionId' is distinct from p_session_id::text
     or a->>'workplaceId' is distinct from p_workplace_id::text then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  target:=public.c_clinical_report_target(p_record_id);
  if target->>'eligible' is distinct from 'true' or target->>'patientId' is distinct from p_patient_id::text then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  begin deadline:=(a->>'expiresAt')::timestamptz;
  exception when others then raise exception using errcode='42501',message='NO_ACTIVE_SESSION'; end;
  if deadline is null or not isfinite(deadline) or deadline<=statement_timestamp() then
    raise exception using errcode='42501',message='NO_ACTIVE_SESSION';
  end if;
  return jsonb_build_object(
    'patientId',p_patient_id,'sessionId',p_session_id,'workplaceId',p_workplace_id,
    'recordId',p_record_id,'expiresAt',deadline,
    'files',coalesce((select jsonb_agg(jsonb_build_object(
      'id',f.id,'name','report-'||f.id::text||case f.file_mime
        when 'application/pdf' then '.pdf' when 'image/jpeg' then '.jpg' else '.png' end,
      'mime',f.file_mime,'size',f.file_bytes) order by f.id)
      from public.b_record_attachments f
      where f.record_id=p_record_id and f.storage_bucket='medical-files'), '[]'::jsonb)
  );
end;
$b_files$;
revoke all on function public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid) to authenticated;

-- Extend the existing patient-owned signer lookup to an appointment doctor.
-- Edge Function b-report-download continues to require a verified JWT and
-- creates a short-lived signed URL only after this function succeeds.
create or replace function public.b_get_my_attachment_location(p_attachment_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,carelink_private as $b_location$
declare location jsonb; target jsonb; record_id uuid; patient_id uuid; ctx jsonb;
begin
  if exists(select from carelink_private.active_login() l where l.role='patient') then
    select jsonb_build_object('path',a.object_path,'bucket',a.storage_bucket,'audience','patient') into location
    from public.b_record_attachments a
    where a.id=p_attachment_id and (
      exists(select from public.b_medical_records r where r.id=a.record_id
        and r.patient_id=public.b_my_patient_id() and r.status='active'
        and a.storage_bucket in ('medical-files','b-private-reports'))
      or exists(select from public.b_report_submissions s where s.id=a.submission_id
        and s.patient_id=public.b_my_patient_id() and s.status='pending_patient' and s.expires_at>now()
        and s.storage_state='quarantined' and s.purge_completed_at is null)
    );
  end if;
  if location is not null then return location; end if;

  select r.id,r.patient_id into record_id,patient_id
  from public.b_record_attachments f
  join public.b_medical_records r on r.id=f.record_id
  where f.id=p_attachment_id and f.storage_bucket='medical-files'
    and r.status='active' and r.visibility='shared' and r.record_type in ('lab','imaging');
  if record_id is null then return null; end if;
  target:=public.c_clinical_report_target(record_id);
  if target->>'eligible' is distinct from 'true' then return null; end if;
  ctx:=public.c_clinical_context(patient_id,'report_read');
  perform carelink_private.b_doctor_clinical_context(patient_id,
    (ctx->>'sessionId')::uuid,(ctx->>'workplaceId')::uuid,'report_read');
  if ctx->>'expiresAt' is null or (ctx->>'expiresAt')::timestamptz<=statement_timestamp() then return null; end if;

  select jsonb_build_object('path',f.object_path,'bucket',f.storage_bucket,'audience','doctor',
    'expiresAt',ctx->>'expiresAt') into location
  from public.b_record_attachments f where f.id=p_attachment_id and f.storage_bucket='medical-files';
  return location;
end;
$b_location$;
revoke all on function public.b_get_my_attachment_location(uuid) from public,anon;
grant execute on function public.b_get_my_attachment_location(uuid) to authenticated;

-- The Edge Function calls this only after Storage has created a signed URL.
-- Re-resolve the attachment under the caller JWT so the audit row and URL
-- issuance cannot rely on stale client-supplied role or patient identifiers.
create function public.b_log_my_attachment_url_issued(p_attachment_id uuid)
returns void language plpgsql security definer
set search_path=pg_catalog,public,carelink_private as $b_file_audit$
declare location jsonb; patient_id uuid; ctx jsonb; actor_role text;
begin
  location:=public.b_get_my_attachment_location(p_attachment_id);
  if location is null then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
  select l.role into actor_role from carelink_private.active_login() l;
  if actor_role='doctor' then
    select r.patient_id into patient_id
    from public.b_record_attachments f join public.b_medical_records r on r.id=f.record_id
    where f.id=p_attachment_id and f.storage_bucket='medical-files';
    if patient_id is null then raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE'; end if;
    ctx:=public.c_clinical_context(patient_id,'report_read');
    perform carelink_private.b_doctor_clinical_context(patient_id,
      (ctx->>'sessionId')::uuid,(ctx->>'workplaceId')::uuid,'report_read');
    perform public.log_audit('file.url_issued','record_attachment',p_attachment_id,
      jsonb_build_object('sessionId',ctx->'sessionId','workplaceId',ctx->'workplaceId'));
  elsif actor_role='patient' then
    perform public.log_audit('file.url_issued','record_attachment',p_attachment_id,'{}'::jsonb);
  else
    raise exception using errcode='42501',message='ATTACHMENT_UNAVAILABLE';
  end if;
end;
$b_file_audit$;
revoke all on function public.b_log_my_attachment_url_issued(uuid) from public,anon;
grant execute on function public.b_log_my_attachment_url_issued(uuid) to authenticated;

commit;
