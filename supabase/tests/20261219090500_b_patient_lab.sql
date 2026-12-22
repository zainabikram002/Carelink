-- Run after 000_core.sql, all A migrations and all B migrations on a disposable local DB.
-- Use A's real login/session and role-resolution functions; never install auth stand-ins.
begin;
do $$
declare t text;
begin
  foreach t in array array[
    'b_patient_details','b_health_profiles','b_medical_records','b_record_versions',
    'b_report_submissions','b_record_attachments','b_correction_requests',
    'b_lab_lookup_attempts','b_lab_verified_patients','b_lab_security_events'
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
    'public.b_submit_my_correction_request(uuid,jsonb)',
    'public.b_list_my_record_attachments(uuid)', 'public.b_lab_verify_patient(text,text)',
    'public.b_get_my_lab_submission_context(text,text,date,boolean)',
    'public.b_list_my_lab_inbox()', 'public.b_list_my_lab_submissions()',
    'public.b_get_my_lab_workspace()', 'public.b_list_my_timeline_filter_options()',
    'public.b_cancel_my_lab_submission(uuid)'
  ] loop
    if not has_function_privilege('authenticated', t, 'EXECUTE') then
      raise exception 'Authenticated patient RPC unavailable: %', t;
    end if;
  end loop;
  if has_function_privilege('authenticated','public.b_get_my_attachment_path(uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.b_consume_attachment_download_ticket(uuid)','EXECUTE')
     or has_function_privilege('authenticated','public.b_log_my_attachment_url_issued(uuid)','EXECUTE')
     or not has_function_privilege('authenticated','public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid)','EXECUTE')
     or has_function_privilege('anon','public.b_list_authorized_report_attachments(uuid,uuid,uuid,uuid)','EXECUTE') then
    raise exception 'Browser role can directly obtain a private attachment path';
  end if;
  if has_function_privilege('authenticated',
      'public.b_create_external_upload(uuid,uuid,text,text,text,text,date,text,text,bigint,text)', 'EXECUTE')
     or not has_function_privilege('service_role',
      'public.b_create_external_upload(uuid,uuid,text,text,text,text,date,text,text,bigint,text)', 'EXECUTE') then
    raise exception 'External upload finalizer must be service-role-only';
  end if;
  if has_function_privilege('authenticated',
      'public.b_create_lab_submission(uuid,uuid,uuid,text,date,text,text,text,text,bigint,text,boolean)', 'EXECUTE')
     or not has_function_privilege('service_role',
      'public.b_create_lab_submission(uuid,uuid,uuid,text,date,text,text,text,text,bigint,text,boolean)', 'EXECUTE') then
    raise exception 'Laboratory submission finalizer must be service-role-only';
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
  if pg_get_function_result('public.b_reports_due_for_purge()'::regprocedure)
       is distinct from 'TABLE(id uuid, object_path text, storage_bucket text, action text)' then
    raise exception 'Purge RPC must expose the four lifecycle columns';
  end if;
  foreach t in array array[
    'public.c_doctor_shared_details(uuid,uuid,uuid)',
    'public.c_clinical_visible_record(uuid)',
    'public.c_demo_allergy_tags(uuid)',
    'public.c_clinical_write_record(uuid,text,jsonb,jsonb)',
    'public.c_clinical_stop_record(uuid,text)',
    'public.c_clinical_report_target(uuid)',
    'public.c_clinical_mark_reviewed(uuid,uuid)'
  ] loop
    if to_regprocedure(t) is null or has_function_privilege('authenticated',t,'EXECUTE') then
      raise exception 'Clinical bridge missing or directly executable by clients: %',t;
    end if;
  end loop;
  if not has_function_privilege('authenticated','public.b_list_doctor_timeline(uuid,jsonb,integer)','EXECUTE')
     or not has_function_privilege('authenticated','public.create_medical_record(uuid,text,jsonb,jsonb)','EXECUTE') then
    raise exception 'Approved doctor workflow entry points are unavailable';
  end if;
end $$;

-- The test transaction rolls back its data. Required audit/notification functions come from A.
create temporary table b_patient_lab_test_ids(
  patient_user uuid, patient_id uuid, patient_login uuid,
  other_patient_login uuid, lab_user uuid, lab_login uuid, other_lab_login uuid,
  other_submission uuid, own_submission uuid,
  declined_submission uuid, expired_submission uuid, own_attachment uuid, other_attachment uuid,
  own_download_ticket uuid, own_submission_expires_at timestamptz,
  declined_attachment uuid, expired_attachment uuid,
  no_attachment_record uuid, other_lab_user uuid, other_lab_id uuid, foreign_submission uuid
) on commit drop;

do $b_require_a$
begin
  if to_regprocedure('public.resolve_active_role(public.user_role)') is null
     or to_regprocedure('public.a_begin_login(text,text,public.user_role)') is null
     or to_regprocedure('public.a_finish_login(uuid,uuid,uuid)') is null
     or to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null
     or to_regprocedure('public.notify(uuid,text,text,text,text,uuid,text)') is null then
    raise exception 'B tests require actual A authentication, audit and notification migrations';
  end if;
end
$b_require_a$;

do $$
declare
  p_user uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  lab_user uuid := gen_random_uuid();
  other_lab_user uuid := gen_random_uuid();
  p_login uuid := gen_random_uuid();
  other_login uuid := gen_random_uuid();
  lab_login uuid := gen_random_uuid();
  other_lab_login uuid := gen_random_uuid();
  patient uuid := gen_random_uuid();
  other_patient uuid := gen_random_uuid();
  lab_id uuid := gen_random_uuid();
  other_lab_id uuid := gen_random_uuid();
  own_submission uuid := gen_random_uuid();
  other_submission uuid := gen_random_uuid();
  declined_submission uuid := gen_random_uuid();
  expired_submission uuid := gen_random_uuid();
  own_attachment uuid := gen_random_uuid();
  other_attachment uuid := gen_random_uuid();
  declined_attachment uuid := gen_random_uuid();
  expired_attachment uuid := gen_random_uuid();
  foreign_submission uuid := gen_random_uuid();
  no_attachment_record uuid := gen_random_uuid();
  response jsonb;
  login_attempt uuid;
  login_result jsonb;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (p_user,'b-test-1@carelink.invalid',now()),(other_user,'b-test-2@carelink.invalid',now()),
    (lab_user,'b-test-lab@carelink.invalid',now()),(other_lab_user,'b-test-lab-2@carelink.invalid',now());
  insert into auth.sessions(id,user_id) values
    (p_login,p_user),(other_login,other_user),(lab_login,lab_user),(other_lab_login,other_lab_user);
  insert into public.profiles(id,full_name,email) values
    (p_user,'B SQL test patient','b-test-1@carelink.invalid'),
    (other_user,'Other B patient','b-test-2@carelink.invalid'),
    (lab_user,'B SQL test lab user','b-test-lab@carelink.invalid'),
    (other_lab_user,'Other B SQL lab user','b-test-lab-2@carelink.invalid');
  insert into public.patients(id,user_id,carelink_id,identity_hash) values
    (patient,p_user,'CL-B-TEST-1',decode(repeat('01',32),'hex')),
    (other_patient,other_user,'CL-B-TEST-2',decode(repeat('02',32),'hex'));
  insert into public.role_assignments(user_id,role,status) values
    (p_user,'patient','active'),(other_user,'patient','active');
  insert into public.b_patient_details(patient_id,date_of_birth,gender,identity_type)
    values(patient,'2000-01-01','prefer_not_to_say','cnic'),
      (other_patient,'2000-01-01','prefer_not_to_say','cnic');
  insert into public.laboratories(id,name,verification_status,account_status)
    values(lab_id,'B test laboratory','approved','active'),
      (other_lab_id,'Other B test laboratory','approved','active');
  insert into public.role_assignments(user_id,role,status,context_type,context_id)
    values(lab_user,'lab_staff','active','laboratory',lab_id),
      (other_lab_user,'lab_staff','active','laboratory',other_lab_id);
  login_attempt:=(public.a_begin_login('b-test-1@carelink.invalid','portal','patient')->>'attempt')::uuid;
  login_result:=public.a_finish_login(login_attempt,p_user,p_login);
  if login_result->>'ok' is distinct from 'true' then raise exception 'A patient login fixture failed: %',login_result; end if;
  login_attempt:=(public.a_begin_login('b-test-2@carelink.invalid','portal','patient')->>'attempt')::uuid;
  login_result:=public.a_finish_login(login_attempt,other_user,other_login);
  if login_result->>'ok' is distinct from 'true' then raise exception 'A second patient login fixture failed: %',login_result; end if;
  login_attempt:=(public.a_begin_login('b-test-lab@carelink.invalid','portal','lab_staff')->>'attempt')::uuid;
  login_result:=public.a_finish_login(login_attempt,lab_user,lab_login);
  if login_result->>'ok' is distinct from 'true' then raise exception 'A lab login fixture failed: %',login_result; end if;
  login_attempt:=(public.a_begin_login('b-test-lab-2@carelink.invalid','portal','lab_staff')->>'attempt')::uuid;
  login_result:=public.a_finish_login(login_attempt,other_lab_user,other_lab_login);
  if login_result->>'ok' is distinct from 'true' then raise exception 'A second lab login fixture failed: %',login_result; end if;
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
      'application/pdf',5,repeat('d',64)),
    (foreign_submission,patient,other_lab_id,other_lab_user,'lab','Foreign lab report','2026-12-19',patient::text||'/foreign-lab.pdf',
      'application/pdf',8,repeat('2',64));
  insert into public.b_record_attachments(id,submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(own_attachment,own_submission,patient::text||'/own-attachment.pdf','application/pdf',5,repeat('e',64));
  insert into public.b_record_attachments(id,submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(other_attachment,other_submission,other_patient::text||'/other-attachment.pdf','application/pdf',7,repeat('1',64));
  insert into public.b_record_attachments(id,submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(declined_attachment,declined_submission,patient::text||'/declined-attachment.pdf','application/pdf',7,repeat('2',64));
  insert into public.b_record_attachments(id,submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(expired_attachment,expired_submission,patient::text||'/expired-attachment.pdf','application/pdf',7,repeat('3',64));
  insert into public.b_medical_records(id,patient_id,record_type,record_source,event_date,title,author_user_id)
    values(no_attachment_record,patient,'lab','patient_uploaded',now(),'Record without an attachment',p_user);
  update public.b_report_submissions set submitted_at=now()-interval '8 days',
    expires_at=now()-interval '1 day' where id=expired_submission;
  insert into b_patient_lab_test_ids(
    patient_user,patient_id,patient_login,other_patient_login,lab_user,lab_login,other_lab_login,
    other_submission,own_submission,declined_submission,expired_submission,own_attachment,other_attachment,
    own_download_ticket,own_submission_expires_at,declined_attachment,expired_attachment,
    no_attachment_record,other_lab_user,other_lab_id,foreign_submission
  ) values(
    p_user,patient,p_login,other_login,lab_user,lab_login,other_lab_login,
    other_submission,own_submission,declined_submission,expired_submission,own_attachment,other_attachment,
    null,(select expires_at from public.b_report_submissions where id=own_submission),
    declined_attachment,expired_attachment,no_attachment_record,other_lab_user,other_lab_id,foreign_submission
  );
  perform set_config('b_test.fixture',
    (select to_jsonb(ids)::text from b_patient_lab_test_ids ids),true);
end $$;

set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','authenticated')::text,true) from jsonb_populate_record(
    null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $$
declare ids b_patient_lab_test_ids%rowtype; response jsonb; timeline jsonb; profile jsonb; options jsonb; inbox jsonb; lab_history jsonb; context jsonb;
  attempt integer; v_message text; record_id uuid; location jsonb;
begin
  select * into ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb);
  if public.b_my_patient_id() <> ids.patient_id then raise exception 'Patient identity isolation failed'; end if;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ids.lab_user,'session_id',ids.lab_login,
    'role','authenticated')::text,true);
  begin
    perform public.b_my_patient_id();
    raise exception 'Patient operation succeeded in the wrong active role';
  exception when raise_exception then
    get stacked diagnostics v_message=message_text;
    if v_message<>'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ids.patient_user,'session_id',ids.patient_login,
    'role','authenticated')::text,true);
  if public.b_get_my_profile()->>'carelinkId' <> 'CL-B-TEST-1' then raise exception 'Profile self-read failed'; end if;
  if public.b_get_my_record(gen_random_uuid()) is not null then raise exception 'Unknown record must not resolve'; end if;
  inbox := public.b_list_my_lab_inbox();
  if not exists(select 1 from jsonb_array_elements(inbox) inbox_item(value)
      where inbox_item.value->>'id'=ids.own_submission::text and jsonb_array_length(inbox_item.value->'attachments')=1)
     or exists(select 1 from jsonb_array_elements(inbox) inbox_item(value)
      where inbox_item.value->>'id'=ids.other_submission::text) then
    raise exception 'Patient inbox attachment metadata was missing or crossed patient scope';
  end if;
  location:=public.b_get_my_attachment_location(ids.own_attachment);
  if location ? 'path' or location ? 'bucket' or location->>'audience' is distinct from 'patient'
     or location->>'ticket' is null
      or (location->>'expiresAt')::timestamptz > ids.own_submission_expires_at then
    raise exception 'Pending inbox download must return an opaque ticket without Storage metadata';
  end if;
  ids.own_download_ticket := (location->>'ticket')::uuid;
  perform set_config('b_test.fixture',jsonb_set(current_setting('b_test.fixture')::jsonb,
    '{own_download_ticket}',to_jsonb(ids.own_download_ticket),true)::text,true);
  options := public.b_list_my_timeline_filter_options();
  if jsonb_array_length(options->'labs') <> 0 or jsonb_typeof(options->'doctors') <> 'array'
     or jsonb_typeof(options->'hospitals') <> 'array' or jsonb_typeof(options->'episodes') <> 'array'
     or jsonb_typeof(options->'bodyRegions') <> 'array' then
    raise exception 'Patient timeline filters must return only available patient-owned options';
  end if;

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

  perform set_config('request.jwt.claims',jsonb_build_object('sub',ids.lab_user,'session_id',ids.lab_login,
    'role','authenticated')::text,true);
  begin
    perform public.b_decide_lab_submission(ids.own_submission,'accept',null);
    raise exception 'Patient report decision succeeded under the wrong active role';
  exception when raise_exception then
    get stacked diagnostics v_message=message_text;
    if v_message<>'FORBIDDEN' then raise; end if;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ids.patient_user,'session_id',ids.patient_login,
    'role','authenticated')::text,true);
  begin
    perform public.b_decide_lab_submission(ids.other_submission,'decline','Foreign report');
    raise exception 'Cross-patient report decision was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.b_decide_lab_submission(ids.own_submission,'accept',null);
    raise exception 'Direct patient acceptance bypassed storage orchestration';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message=message_text;
    if v_message<>'USE_LAB_STORAGE_ORCHESTRATOR' then raise; end if;
  end;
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
  response := public.b_decide_lab_submission(ids.declined_submission,'decline','Incorrect report');
  if response->>'status' <> 'declined' then raise exception 'Patient decline did not persist'; end if;
  if (response->>'purgeAfter')::timestamptz
       not between now()+interval '23 hours' and now()+interval '25 hours' then
    raise exception 'Declined report purge grace period is not 24 hours';
  end if;

  -- Lab verification returns only a masked match. Five failures are allowed;
  -- the sixth request is rate limited and the lab receives a security flag.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ids.lab_user,'session_id',ids.lab_login,
    'role','authenticated')::text,true);
  lab_history := public.b_list_my_lab_submissions();
  if not exists(select 1 from jsonb_array_elements(lab_history) lab_item(value)
      where lab_item.value->>'id'=ids.own_submission::text)
     or exists(select 1 from jsonb_array_elements(lab_history) lab_item(value)
      where lab_item.value->>'id'=ids.foreign_submission::text) then
    raise exception 'Laboratory history crossed organization boundaries';
  end if;
  if exists(select 1 from jsonb_array_elements(lab_history) lab_item(value)
      where lab_item.value->>'id'=ids.own_submission::text and
        (lab_item.value ? 'patientId' or lab_item.value ? 'object_path' or lab_item.value ? 'file_sha256')) then
    raise exception 'Laboratory history exposed internal patient or storage identifiers';
  end if;
  begin
    perform public.b_cancel_my_lab_submission(ids.foreign_submission);
    raise exception 'A laboratory cancelled another laboratory report';
  exception when insufficient_privilege then null;
  end;
  perform public.b_cancel_my_lab_submission(ids.other_submission);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ids.other_lab_user,'session_id',ids.other_lab_login,
    'role','authenticated')::text,true);
  lab_history := public.b_list_my_lab_submissions();
  if jsonb_array_length(lab_history) <> 1 or lab_history->0->>'id' <> ids.foreign_submission::text then
    raise exception 'Second laboratory could not see only its own report';
  end if;
  perform public.b_cancel_my_lab_submission(ids.foreign_submission);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',ids.lab_user,'session_id',ids.lab_login,
    'role','authenticated')::text,true);
  response := public.b_lab_verify_patient('CL-B-TEST-1','2000-01-01');
  context := public.b_get_my_lab_submission_context('CL-B-TEST-1','CBC','2026-12-19',false);
  if context->>'duplicate' <> 'true' then raise exception 'Duplicate lab report was not detected by the live context RPC'; end if;
  context := public.b_get_my_lab_submission_context('CL-B-TEST-1','CBC','2026-12-19',true);
  if context->>'patientId' <> ids.patient_id::text or context ? 'duplicate' then
    raise exception 'Confirmed duplicate did not return the patient-scoped submission context';
  end if;
  if response->>'matched' <> 'true' or response->>'maskedName' <> 'B p.' or
     (select count(*) from jsonb_object_keys(response)) <> 3 or response ? 'identityNumber' or response ? 'dateOfBirth' then
    raise exception 'Lab verification did not return only the masked patient match';
  end if;
  response := public.b_lab_verify_patient('CL-B-TEST-1','2000-01-01');
  if response->>'matched' <> 'true' or (select count(*) from jsonb_object_keys(response)) <> 3 then
    raise exception 'Repeated successful verification returned an invalid match';
  end if;
  response := public.b_lab_verify_patient('CL-B-TEST-1','7319');
  if response->>'error' <> 'IDENTITY_MISMATCH' then
    raise exception 'Unbacked last-four verification must fail closed';
  end if;
  for attempt in 1..4 loop
    response := public.b_lab_verify_patient('CL-B-TEST-1','2001-01-01');
    if response->>'error' <> 'IDENTITY_MISMATCH' then
      raise exception 'Failed verification % did not return identity mismatch', attempt;
    end if;
  end loop;
  begin
    response := public.b_lab_verify_patient('CL-B-TEST-1','2001-01-01');
    raise exception 'Sixth failed lookup was not rate limited';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'RATE_LIMITED' then raise; end if;
  end;
end $$;
reset role;

-- Pending inbox downloads also use the one-use private signer ticket.
do $b_prepare_expired_ticket$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb);
  update carelink_private.b_attachment_download_grants
    set expires_at=statement_timestamp()-interval '1 second' where ticket=ids.own_download_ticket;
end
$b_prepare_expired_ticket$;
set local role service_role;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','service_role')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $b_pending_attachment_path$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  begin
    perform public.b_consume_attachment_download_ticket(ids.own_download_ticket);
    raise exception 'Expired attachment ticket was accepted';
  exception when insufficient_privilege then
    if sqlerrm<>'ATTACHMENT_UNAVAILABLE' then raise; end if;
  end;
end
$b_pending_expired_ticket$;
reset role;

-- Fixture mutations stay with the migration/test owner; the service role below
-- exercises only the intended ticket RPC.
do $b_prepare_changed_attachment$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb);
  update carelink_private.b_attachment_download_grants
    set expires_at=statement_timestamp()+interval '1 minute' where ticket=ids.own_download_ticket;
  update public.b_record_attachments set object_path=ids.patient_id::text||'/changed-during-signing.pdf'
    where id=ids.own_attachment;
end
$b_prepare_changed_attachment$;
set local role service_role;
do $b_pending_changed_attachment$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb);
  begin
    perform public.b_consume_attachment_download_ticket(ids.own_download_ticket);
    raise exception 'Changed attachment location was accepted';
  exception when insufficient_privilege then
    if sqlerrm<>'ATTACHMENT_UNAVAILABLE' then raise; end if;
  end;
end
$b_pending_changed_attachment$;
reset role;
do $b_restore_attachment_path$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb);
  update public.b_record_attachments set object_path=ids.patient_id::text||'/own-attachment.pdf'
    where id=ids.own_attachment;
end
$b_restore_attachment_path$;
set local role service_role;
do $b_consume_pending_attachment$
declare ids b_patient_lab_test_ids%rowtype; location jsonb;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb);
  location:=public.b_consume_attachment_download_ticket(ids.own_download_ticket);
  if location->>'bucket' is distinct from 'quarantine'
     or location->>'path' is distinct from (ids.patient_id::text||'/own-attachment.pdf') then
    raise exception 'Trusted signer could not resolve the pending inbox file';
  end if;
end
$b_consume_pending_attachment$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','authenticated')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $$ begin
  perform public.b_confirm_my_attachment_download((current_setting('b_test.fixture')::jsonb->>'own_download_ticket')::uuid);
end $$;
reset role;

-- Verify private effects as fixture owner after the authenticated RPCs.
do $effects$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  if (select status from public.b_report_submissions where id=ids.other_submission) <> 'cancelled' then
    raise exception 'Laboratory could not cancel its own pending report';
  end if;
  if (select status from public.b_report_submissions where id=ids.foreign_submission) <> 'cancelled' then
    raise exception 'Second laboratory could not cancel its own pending report';
  end if;
  if not exists(select 1 from public.b_lab_security_events where staff_user_id=(select lab_user from b_patient_lab_test_ids)
      and laboratory_id=(select l.id from public.laboratories l where l.name='B test laboratory')
      and kind='identity_lookup_limit') then
    raise exception 'Fifth failed lookup did not flag the laboratory';
  end if;
end $effects$;

-- The trusted orchestrator is the only acceptance writer. This SQL rehearsal
-- simulates its successful Storage move by running the service-only finalizer.
set local role service_role;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','service_role')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $b_acceptance$
declare ids b_patient_lab_test_ids%rowtype; reservation jsonb; result jsonb; repeat_reservation jsonb;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  begin
    perform public.b_begin_lab_acceptance(ids.other_submission,ids.patient_user);
    raise exception 'Cross-patient reservation allowed';
  exception when insufficient_privilege then
    if sqlerrm<>'SUBMISSION_NOT_FOUND_OR_FORBIDDEN' then raise; end if;
  end;
  -- Simulate a failed move and require a fresh reservation.
  reservation:=public.b_begin_lab_acceptance(ids.own_submission,ids.patient_user);
  perform public.b_abort_lab_acceptance(ids.own_submission,(reservation->>'token')::uuid);
  begin
    perform public.b_finalize_lab_acceptance(ids.own_submission,(reservation->>'token')::uuid,ids.patient_user);
    raise exception 'Aborted acceptance succeeded';
  exception when sqlstate '55000' then
    if sqlerrm<>'ACCEPTANCE_RESERVATION_EXPIRED' then raise; end if;
  end;
  reservation:=public.b_begin_lab_acceptance(ids.own_submission,ids.patient_user);
  if reservation->>'alreadyAccepted'='true' or reservation->>'path' is null
     or reservation->>'sourceBucket' is distinct from 'quarantine' then
    raise exception 'Acceptance reservation did not return the quarantined object';
  end if;
  result:=public.b_finalize_lab_acceptance(ids.own_submission,(reservation->>'token')::uuid,ids.patient_user);
  if result->>'status' is distinct from 'accepted' then raise exception 'Service finalizer did not accept the report'; end if;
  repeat_reservation:=public.b_begin_lab_acceptance(ids.own_submission,ids.patient_user);
  if repeat_reservation->>'alreadyAccepted' is distinct from 'true' then
    raise exception 'Repeated acceptance was not idempotent';
  end if;
  if (select count(*) from public.b_medical_records where id=(select medical_record_id
      from public.b_report_submissions where id=ids.own_submission)
      and visibility='private_until_shared' and status='active')<>1 then
    raise exception 'Accepted report did not create exactly one private medical record';
  end if;
  if (select count(*) from public.b_record_attachments where id=ids.own_attachment
      and record_id=(select medical_record_id from public.b_report_submissions where id=ids.own_submission)
      and submission_id is null and storage_bucket='medical-files')<>1 then
    raise exception 'Acceptance did not preserve the attachment ID while moving metadata';
  end if;
end
$b_acceptance$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','authenticated')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $b_patient_attachment_read$
declare ids b_patient_lab_test_ids%rowtype; timeline jsonb; response jsonb; record_id uuid; location jsonb;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  assert jsonb_array_length(public.b_list_my_timeline_filter_options()->'labs')=1;
  timeline:=public.b_list_my_timeline('{}'::jsonb,1);
  if (select count(*) from jsonb_array_elements(timeline->'items') as item(value)
      where item.value->>'title'='CBC')<>1 then
    raise exception 'Accepted report did not appear exactly once in the patient timeline';
  end if;
  if exists(select from jsonb_array_elements(timeline->'items') item(value)
      where item.value->>'title' in ('CMP','Old panel')) then
    raise exception 'Declined or pending/expired report appeared in the timeline';
  end if;
  select (item.value->>'id')::uuid into strict record_id from jsonb_array_elements(timeline->'items') item(value)
    where item.value->>'title'='CBC';
  response:=public.b_list_my_record_attachments(record_id);
  if jsonb_array_length(response)<>1 or
     not (response @> jsonb_build_array(jsonb_build_object('id',ids.own_attachment::text))) then
    raise exception 'Accepted record attachment identities were not preserved';
  end if;
  location:=public.b_get_my_attachment_location(ids.own_attachment);
  if location ? 'path' or location ? 'bucket' or location->>'audience' is distinct from 'patient'
     or (location->>'ticket') !~ '^[0-9a-f-]{36}$'
     or location->>'expiresAt' is null then
    raise exception 'Patient attachment authorization must return an opaque short-lived ticket only';
  end if;
  ids.own_download_ticket := (location->>'ticket')::uuid;
  perform set_config('b_test.fixture',jsonb_set(current_setting('b_test.fixture')::jsonb,
    '{own_download_ticket}',to_jsonb(ids.own_download_ticket),true)::text,true);
  begin
    perform public.b_get_my_attachment_location(ids.other_attachment);
    raise exception 'Patient resolved another patient attachment';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.b_get_my_attachment_location(ids.declined_attachment);
    raise exception 'Declined report attachment remained downloadable';
  exception when sqlstate '42501' then null;
  end;
end
$b_patient_attachment_read$;
reset role;

-- The browser may request a one-use ticket but cannot exchange it for a path.
do $$ begin
  if has_function_privilege('authenticated','public.b_consume_attachment_download_ticket(uuid)','EXECUTE') then
    raise exception 'Browser role can consume a private attachment ticket';
  end if;
end $$;
set local role service_role;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','service_role')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $b_service_attachment_path$
declare ids b_patient_lab_test_ids%rowtype; location jsonb;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  location:=public.b_consume_attachment_download_ticket(ids.own_download_ticket);
  if location->>'bucket' is distinct from 'medical-files'
     or location->>'path' is distinct from (ids.patient_id::text||'/own-attachment.pdf') then
    raise exception 'Trusted signer could not resolve the authorized patient file';
  end if;
  begin
    perform public.b_consume_attachment_download_ticket(ids.own_download_ticket);
    raise exception 'Attachment ticket was reusable';
  exception when sqlstate '42501' then null;
  end;
end
$b_service_attachment_path$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','authenticated')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $b_confirm_attachment_url$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  perform public.b_confirm_my_attachment_download(ids.own_download_ticket);
end
$b_confirm_attachment_url$;
reset role;

-- Prepare synthetic rate-limit rows as the fixture owner, then exercise the
-- authenticated laboratory RPC under the lab role below.
insert into public.b_report_submissions(patient_id,laboratory_id,submitted_by,record_type,
  test_name,test_date,object_path,file_mime,file_bytes,file_sha256)
select ids.patient_id,own.laboratory_id,own.submitted_by,'lab','rate-limit-'||series.n,'2026-12-19',
  ids.patient_id::text||'/rate-limit-'||series.n||'.pdf','application/pdf',5,repeat('3',64)
from b_patient_lab_test_ids ids
join public.b_report_submissions own on own.id=ids.own_submission
cross join generate_series(1,27) as series(n);
-- Enforce the 30 submissions/hour cap at the live context RPC boundary.
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',lab_user,'session_id',lab_login,
  'role','authenticated')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $$
declare v_message text;
begin
  begin
    perform public.b_get_my_lab_submission_context('CL-B-TEST-1','Rate limit test','2026-12-19',false);
    raise exception 'Laboratory submission rate limit was not enforced';
  exception when sqlstate '55000' then
    get stacked diagnostics v_message = message_text;
    if v_message <> 'RATE_LIMITED' then raise; end if;
  end;
end $$;
reset role;

set local role service_role;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','service_role')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $$
declare expired_count integer;
  ids b_patient_lab_test_ids%rowtype; purge_row record; moving_id uuid; moving_path text;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  expired_count := public.b_expire_lab_submissions();
  if expired_count <> 1 then raise exception 'Expired report transition count mismatch'; end if;
  if not exists(select 1 from public.b_report_submissions where test_name='Old panel' and status='expired') then
    raise exception 'Overdue report was not expired';
  end if;
  update public.b_report_submissions set purge_after=now()-interval '1 minute' where id=ids.expired_submission;
  update public.b_report_submissions set purge_after=now()-interval '1 minute' where id=ids.declined_submission;
  -- Use a separate pending upload. The cancelled cross-patient fixture cannot be moving.
  select id,object_path into strict moving_id,moving_path from public.b_report_submissions
    where patient_id=ids.patient_id and test_name='rate-limit-1' and status='pending_patient';
  insert into public.b_record_attachments(submission_id,object_path,file_mime,file_bytes,file_sha256)
    values(moving_id,moving_path,'application/pdf',5,repeat('3',64));
  update public.b_report_submissions set storage_state='moving',storage_move_started_at=now()-interval '11 minutes'
    where id=moving_id;
  select * into purge_row from public.b_reports_due_for_purge()
    where id=ids.expired_submission and action='purge';
  if not found or purge_row.storage_bucket is distinct from 'quarantine'
     or purge_row.object_path is distinct from (select object_path from public.b_report_submissions where id=ids.expired_submission) then
    raise exception 'Expired purge candidate did not return its quarantine object';
  end if;
  select * into purge_row from public.b_reports_due_for_purge()
    where id=moving_id and action='rollback_move';
  if not found or purge_row.storage_bucket is distinct from 'medical-files'
     or purge_row.object_path is distinct from moving_path then
    raise exception 'Stale move rollback did not return the destination object';
  end if;
  select * into purge_row from public.b_reports_due_for_purge()
    where id=ids.own_submission and action='cleanup_source';
  if not found or purge_row.storage_bucket is distinct from 'quarantine'
     or purge_row.object_path is distinct from (select object_path from public.b_report_submissions where id=ids.own_submission) then
    raise exception 'Accepted source cleanup did not return its original quarantine object';
  end if;
  perform public.b_mark_lab_move_recovered(moving_id);
  if (select storage_state from public.b_report_submissions where id=moving_id) is distinct from 'quarantined' then
    raise exception 'Storage move recovery did not restore quarantined metadata';
  end if;
  perform public.b_mark_lab_source_cleaned(ids.own_submission);
  if (select source_cleanup_pending from public.b_report_submissions where id=ids.own_submission) then
    raise exception 'Source cleanup acknowledgement did not clear its pending flag';
  end if;
  perform public.b_mark_report_purged(ids.expired_submission);
  perform public.b_mark_report_purged(ids.declined_submission);
  if (select count(*) from public.b_report_submissions where id in (ids.expired_submission,ids.declined_submission)
      and storage_state='purged' and purge_completed_at is not null)<>2 then
    raise exception 'Purge completion metadata was not recorded';
  end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',patient_user,'session_id',patient_login,
  'role','authenticated')::text,true) from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
do $b_expired_file$
declare ids b_patient_lab_test_ids%rowtype;
begin
  select * into strict ids from jsonb_populate_record(null::b_patient_lab_test_ids,current_setting('b_test.fixture')::jsonb) ids;
  begin
    perform public.b_get_my_attachment_location(ids.expired_attachment);
    raise exception 'Expired report remained downloadable after purge';
  exception when sqlstate '42501' then null;
  end;
  begin
    perform public.b_get_my_attachment_location(ids.declined_attachment);
    raise exception 'Declined report remained downloadable after purge';
  exception when sqlstate '42501' then null;
  end;
end
$b_expired_file$;
reset role;
rollback;
