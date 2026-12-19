-- Run after 000_core.sql and all B-owned migrations on a disposable local DB.
-- Structural checks run without fixtures; lifecycle execution requires A's audit/notify RPCs.
begin;
do $$
declare t text;
begin
  foreach t in array array[
    'b_patient_details','b_health_profiles','b_medical_records','b_record_versions',
    'b_report_submissions','b_record_attachments','b_correction_requests'
  ] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass) then
      raise exception 'RLS disabled on %', t;
    end if;
    if has_table_privilege('anon', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
       or has_table_privilege('authenticated', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') then
      raise exception 'Direct client grants present on %', t;
    end if;
  end loop;

  if (select b.public from storage.buckets b where b.id = 'b-private-reports') is distinct from false then
    raise exception 'B report bucket must remain private';
  end if;
  if (select file_size_limit from storage.buckets where id = 'b-private-reports') <> 10485760 then
    raise exception 'B report bucket must enforce the 10 MB cap';
  end if;
  if has_function_privilege('authenticated', 'public.b_expire_lab_submissions()', 'EXECUTE') then
    raise exception 'Authenticated users must not run report expiry';
  end if;
  if not has_function_privilege('authenticated', 'public.b_decide_lab_submission(uuid,text,text)', 'EXECUTE') then
    raise exception 'Patient report decision RPC is not executable by authenticated users';
  end if;
  foreach t in array array[
    'public.b_get_my_profile()', 'public.b_update_my_profile(jsonb)',
    'public.b_get_my_health_profile()', 'public.b_upsert_my_health_profile(jsonb)',
    'public.b_list_my_timeline(jsonb,integer)', 'public.b_get_my_record(uuid)',
    'public.b_set_my_record_visibility(uuid,text)', 'public.b_quarantine_my_record(uuid,text)',
    'public.b_submit_my_correction_request(uuid,jsonb)', 'public.b_get_my_attachment_path(uuid)',
    'public.b_list_my_record_attachments(uuid)'
  ] loop
    if not has_function_privilege('authenticated', t, 'EXECUTE') then
      raise exception 'Authenticated patient RPC unavailable: %', t;
    end if;
  end loop;
  if has_function_privilege('authenticated',
      'public.b_create_external_upload(uuid,uuid,text,text,text,text,date,text,text,bigint,text)', 'EXECUTE')
     or not has_function_privilege('service_role',
      'public.b_create_external_upload(uuid,uuid,text,text,text,text,date,text,text,bigint,text)', 'EXECUTE') then
    raise exception 'External upload finalizer must be service-role-only';
  end if;
  foreach t in array array[
    'public.b_reports_due_for_purge()', 'public.b_mark_report_purged(uuid)',
    'public.b_expire_lab_submissions()'
  ] loop
    if has_function_privilege('authenticated', t, 'EXECUTE')
       or not has_function_privilege('service_role', t, 'EXECUTE') then
      raise exception 'Purge/expiry RPC privilege mismatch: %', t;
    end if;
  end loop;
end $$;

-- Install transaction-local no-op collaborators only when A has not supplied them.
-- The test rolls back, and production B functions still fail closed when these are absent.
create temporary table b_patient_lab_test_ids(
  patient_user uuid, patient_id uuid, other_submission uuid, own_submission uuid,
  declined_submission uuid, expired_submission uuid, own_attachment uuid, second_attachment uuid,
  no_attachment_record uuid
) on commit drop;
grant select on b_patient_lab_test_ids to authenticated;

do $$ begin
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb)') is null then
    execute $stub$create function public.log_audit(text,text,uuid,jsonb) returns void
      language plpgsql as $body$begin return; end$body$$stub$;
  end if;
  if to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    execute $stub$create function public.notify(uuid,text,text,text,text,uuid,text) returns void
      language plpgsql as $body$begin return; end$body$$stub$;
  end if;
end $$;

-- Transaction-local stand-in for the proposed A RPC contract. This is test-only;
-- production B RPCs never fall back to it or implement their own role service.
do $$ declare v_message text; begin
  if to_regprocedure('public.resolve_active_role(public.user_role)') is null then
    perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
    begin
      perform public.b_my_patient_id();
      raise exception 'B patient RPC must fail closed without A active-role resolver';
    exception when sqlstate '55000' then
      get stacked diagnostics v_message = message_text;
      if v_message <> 'ACTIVE_ROLE_CONTEXT_SERVICE_UNAVAILABLE' then raise; end if;
    end;
    execute $stub$create function public.resolve_active_role(public.user_role) returns jsonb
      language sql stable as $body$
      select jsonb_build_object('role',ra.role,'accountStatus',pr.account_status,
        'ctxType',ra.context_type,'ctxId',ra.context_id)
      from public.profiles pr join public.role_assignments ra on ra.user_id=pr.id
      where pr.id=auth.uid() and ra.role=$1 and ra.status='active'
        and current_setting('request.jwt.claim.active_role',true)=$1::text
      limit 1
      $body$$stub$;
  end if;
end $$;

do $$
declare
  p_user uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  lab_user uuid := gen_random_uuid();
  patient uuid := gen_random_uuid();
  other_patient uuid := gen_random_uuid();
  lab_id uuid := gen_random_uuid();
  own_submission uuid := gen_random_uuid();
  other_submission uuid := gen_random_uuid();
  declined_submission uuid := gen_random_uuid();
  expired_submission uuid := gen_random_uuid();
  own_attachment uuid := gen_random_uuid();
  second_attachment uuid := gen_random_uuid();
  no_attachment_record uuid := gen_random_uuid();
  record_id uuid;
  response jsonb;
begin
  insert into auth.users(id) values (p_user),(other_user),(lab_user);
  insert into public.profiles(id,full_name,email) values
    (p_user,'B SQL test patient','b-test-1@carelink.invalid'),
    (other_user,'Other B patient','b-test-2@carelink.invalid'),
    (lab_user,'B SQL test lab user','b-test-lab@carelink.invalid');
  insert into public.patients(id,user_id,carelink_id,identity_hash) values
    (patient,p_user,'CL-B-TEST-1',decode(repeat('01',32),'hex')),
    (other_patient,other_user,'CL-B-TEST-2',decode(repeat('02',32),'hex'));
  insert into public.role_assignments(user_id,role,status) values
    (p_user,'patient','active'),(other_user,'patient','active');
  insert into public.b_patient_details(patient_id,date_of_birth,gender,identity_type)
    values(patient,'2000-01-01','prefer_not_to_say','cnic'),
      (other_patient,'2000-01-01','prefer_not_to_say','cnic');
  insert into public.laboratories(id,name,verification_status,account_status)
    values(lab_id,'B test laboratory','approved','active');
  insert into public.role_assignments(user_id,role,status,context_type,context_id)
    values(lab_user,'lab_staff','active','laboratory',lab_id);
  insert into public.b_report_submissions(id,patient_id,laboratory_id,submitted_by,record_type,
    test_name,test_date,object_path,file_mime,file_bytes,file_sha256)
  values
    (own_submission,patient,lab_id,lab_user,'lab','CBC','2026-12-19',patient::text||'/own.pdf',
      'application/pdf',5,repeat('a',64)),
    (other_submission,other_patient,lab_id,lab_user,'lab','CBC','2026-12-19',other_patient::text||'/other.pdf',
      'application/pdf',5,repeat('b',64)),
    (declined_submission,patient,lab_id,lab_user,'lab','CMP','2026-12-19',patient::text||'/declined.pdf',
      'application/pdf',5,repeat('c',64)),
    (expired_submission,patient,lab_id,lab_user,'lab','Old panel','2026-12-11',patient::text||'/expired.pdf',
      'application/pdf',5,repeat('d',64));
  insert into public.b_record_attachments(id,submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(own_attachment,own_submission,patient::text||'/own-attachment.pdf','application/pdf',5,repeat('e',64));
  insert into public.b_record_attachments(id,submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(second_attachment,own_submission,patient::text||'/second-attachment.pdf','application/pdf',6,repeat('f',64));
  insert into public.b_medical_records(id,patient_id,record_type,record_source,event_date,title,author_user_id)
    values(no_attachment_record,patient,'lab','patient_uploaded',now(),'Record without an attachment',p_user);
  update public.b_report_submissions set submitted_at=now()-interval '8 days',
    expires_at=now()-interval '1 day' where id=expired_submission;
  insert into b_patient_lab_test_ids values(p_user,patient,other_submission,own_submission,
    declined_submission,expired_submission,own_attachment,second_attachment,no_attachment_record);
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', patient_user::text, true),
  set_config('request.jwt.claim.role','authenticated',true),
  set_config('request.jwt.claim.active_role','patient',true) from b_patient_lab_test_ids;
do $$
declare ids b_patient_lab_test_ids%rowtype; response jsonb; timeline jsonb; profile jsonb;
begin
  select * into ids from b_patient_lab_test_ids;
  if public.b_my_patient_id() <> ids.patient_id then raise exception 'Patient identity isolation failed'; end if;
  perform set_config('request.jwt.claim.active_role','lab_staff',true);
  begin
    perform public.b_my_patient_id();
    raise exception 'Patient operation succeeded in the wrong active role';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.active_role','patient',true);
  if public.b_get_my_profile()->>'carelinkId' <> 'CL-B-TEST-1' then raise exception 'Profile self-read failed'; end if;
  if public.b_get_my_record(gen_random_uuid()) is not null then raise exception 'Unknown record must not resolve'; end if;

  profile := jsonb_build_object(
    'bloodGroup','O-negative', 'allergies','[]'::jsonb, 'chronicConditions','[]'::jsonb,
    'medications',jsonb_build_array(
      jsonb_build_object('name','Patient reported','source','patient','details','daily'),
      jsonb_build_object('name','Doctor recorded','source','doctor','details','read-only')),
    'devices','[]'::jsonb, 'organDonor',false,
    'emergencyContact',jsonb_build_object('name','Amina','relation','Sister','phone','03000000000'));
  response := public.b_upsert_my_health_profile(profile);
  if jsonb_array_length(response->'medications') <> 1
     or response->'medications'->0->>'source' <> 'patient' then
    raise exception 'Only patient-reported medication should be written by this RPC';
  end if;
  profile := jsonb_set(profile,'{allergies}',jsonb_build_array(jsonb_build_object(
    'name',' ', 'severity','severe', 'reaction','rash')));
  begin
    perform public.b_upsert_my_health_profile(profile);
    raise exception 'Blank allergy name was accepted';
  exception when sqlstate '22023' then null;
  end;
  profile := jsonb_set(profile,'{allergies}',jsonb_build_array(jsonb_build_object(
    'name','Penicillin', 'severity','unknown', 'reaction','rash')));
  begin
    perform public.b_upsert_my_health_profile(profile);
    raise exception 'Unknown allergy severity was accepted';
  exception when sqlstate '22023' then null;
  end;
  profile := jsonb_set(profile,'{allergies}','[]'::jsonb);
  profile := jsonb_set(profile,'{chronicConditions}',jsonb_build_array('  '));
  begin
    perform public.b_upsert_my_health_profile(profile);
    raise exception 'Blank chronic condition was accepted';
  exception when sqlstate '22023' then null;
  end;
  profile := jsonb_set(profile,'{chronicConditions}','[]'::jsonb);
  profile := jsonb_set(profile,'{devices}',jsonb_build_array(''));
  begin
    perform public.b_upsert_my_health_profile(profile);
    raise exception 'Blank device entry was accepted';
  exception when sqlstate '22023' then null;
  end;
  profile := jsonb_set(profile,'{devices}','[]'::jsonb);
  profile := jsonb_set(profile,'{medications}',jsonb_build_array(jsonb_build_object(
    'name',' ', 'source','patient','details','')));
  begin
    perform public.b_upsert_my_health_profile(profile);
    raise exception 'Blank medication name was accepted';
  exception when sqlstate '22023' then null;
  end;
  profile := jsonb_set(profile,'{medications}','[]'::jsonb);
  profile := jsonb_set(profile,'{emergencyContact}',jsonb_build_object(
    'name',' ', 'relation','Sister','phone','03000000000'));
  begin
    perform public.b_upsert_my_health_profile(profile);
    raise exception 'Blank emergency-contact name was accepted';
  exception when sqlstate '22023' then null;
  end;

  perform set_config('request.jwt.claim.active_role','lab_staff',true);
  begin
    perform public.b_decide_lab_submission(ids.own_submission,'accept',null);
    raise exception 'Patient report decision succeeded under the wrong active role';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.active_role','patient',true);
  begin
    perform public.b_decide_lab_submission(ids.other_submission,'accept',null);
    raise exception 'Cross-patient report decision was allowed';
  exception when insufficient_privilege then null;
  end;
  response := public.b_decide_lab_submission(ids.own_submission,'accept',null);
  if response->>'status' <> 'accepted' then raise exception 'Patient acceptance did not persist'; end if;
  timeline := public.b_list_my_timeline('{}'::jsonb,1);
  if (select count(*) from jsonb_array_elements(timeline->'items') as records(value)
      where records.value->>'title'='CBC') <> 1 then
    raise exception 'Acceptance did not expose exactly one timeline record';
  end if;
  select (records.value->>'id')::uuid into record_id
    from jsonb_array_elements(timeline->'items') as records(value)
    where records.value->>'title'='CBC';
  response := public.b_list_my_record_attachments(record_id);
  if jsonb_array_length(response) <> 2 or
     not (response @> jsonb_build_array(jsonb_build_object('id',ids.own_attachment::text))) or
     not (response @> jsonb_build_array(jsonb_build_object('id',ids.second_attachment::text))) then
    raise exception 'Record attachment lookup did not return every attachment ID';
  end if;
  if jsonb_array_length(public.b_list_my_record_attachments(ids.no_attachment_record)) <> 0 then
    raise exception 'Record without an attachment must return an empty attachment list';
  end if;
  begin
    perform public.b_submit_my_correction_request(ids.no_attachment_record,'{"reason":"   "}'::jsonb);
    raise exception 'Blank correction reason was accepted';
  exception when sqlstate '22023' then null;
  end;
  response := public.b_submit_my_correction_request(ids.no_attachment_record,'{"reason":"Incorrect patient date"}'::jsonb);
  if response->>'status' <> 'pending' then raise exception 'Correction request was not recorded'; end if;
  declare first_request uuid := (response->>'id')::uuid; begin
    response := public.b_submit_my_correction_request(ids.no_attachment_record,'{"reason":"A second explanation"}'::jsonb);
    if (response->>'id')::uuid <> first_request or response->>'existing' <> 'true' then
      raise exception 'A pending correction request was duplicated';
    end if;
  end;
  begin
    perform public.b_quarantine_my_record(ids.no_attachment_record,' x ');
    raise exception 'Short quarantine reason was accepted';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.b_decide_lab_submission(ids.own_submission,'accept',null);
    raise exception 'Repeated acceptance was allowed';
  exception when sqlstate '55000' then null;
  end;
  response := public.b_decide_lab_submission(ids.declined_submission,'decline','Incorrect report');
  if response->>'status' <> 'declined' then raise exception 'Patient decline did not persist'; end if;
  if (response->>'purgeAfter')::timestamptz
       not between now()+interval '23 hours' and now()+interval '25 hours' then
    raise exception 'Declined report purge grace period is not 24 hours';
  end if;
end $$;
reset role;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare expired_count integer;
begin
  expired_count := public.b_expire_lab_submissions();
  if expired_count <> 1 then raise exception 'Expired report transition count mismatch'; end if;
  if not exists(select 1 from public.b_report_submissions where test_name='Old panel' and status='expired') then
    raise exception 'Overdue report was not expired';
  end if;
  if not exists(select 1 from public.b_reports_due_for_purge()) then raise exception 'Expired report not eligible for purge'; end if;
end $$;
reset role;
rollback;
