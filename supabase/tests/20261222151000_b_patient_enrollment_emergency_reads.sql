-- Disposable local integration test for B trusted registration and emergency reads.
begin;
do $b_registration_test$
declare
  owner_id uuid:=gen_random_uuid();
  other_id uuid:=gen_random_uuid();
  registered_id uuid;
  request_key uuid:=gen_random_uuid();
  fingerprint bytea:=sha256('fixture'::bytea);
  publisher uuid:=gen_random_uuid();
  carelink text;
  result jsonb;
  hash bytea:=decode(repeat('a',64),'hex');
  registration jsonb:=jsonb_build_object(
    'email','phase39-owner@carelink.invalid','fullName','Fictional Adult','dateOfBirth','1990-05-14','gender','prefer_not_to_say',
    'identityType','cnic','phone','+923000000042','address','Fictional address',
    'emergencyContact',jsonb_build_object('name','Fictional Contact','relation','Sibling','phone','+923000000043'),
    'consents',jsonb_build_object('terms',true,'privacy',true,'emergency',true));
  versions jsonb:='{"terms":"terms-test-v1","privacy":"privacy-test-v1","emergency":"emergency-test-v1"}'::jsonb;
begin
  assert not has_function_privilege('anon','public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)','EXECUTE');
  assert has_function_privilege('service_role','public.b_complete_patient_registration(uuid,uuid,bytea,text,bytea,jsonb,jsonb)','EXECUTE');
  assert to_regprocedure('public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)') is null;
  insert into auth.users(id,email) values(publisher,'publisher@carelink.invalid');
  insert into public.profiles(id,email,full_name) values(publisher,'publisher@carelink.invalid','Policy Fixture');
  insert into carelink_private.a_enrollment_policy_versions(policy_type,version,content_sha256,created_by)
    select key,value,sha256(convert_to(value,'UTF8')),publisher from jsonb_each_text(versions);
  insert into auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at) values
    (owner_id,'phase39-owner@carelink.invalid',now(),'+923000000042',now()),
    (other_id,'phase39-other@carelink.invalid',now(),'+923000000044',now());
  assert public.a_check_patient_enrollment_rate(owner_id,request_key);
  assert public.a_check_patient_enrollment_rate(owner_id,request_key);
  for i in 1..3 loop
    assert public.a_check_patient_enrollment_rate(owner_id,gen_random_uuid());
  end loop;
  assert not public.a_check_patient_enrollment_rate(owner_id,request_key);
  assert not public.a_check_patient_enrollment_rate(owner_id,gen_random_uuid());
  begin
    perform public.b_complete_patient_registration(owner_id,request_key,hash,'v1',fingerprint,
      registration,versions||'{"terms":"stale"}');
    raise exception 'stale policy accepted';
  exception when serialization_failure then assert sqlerrm='CONSENT_POLICY_CHANGED'; end;
  assert not exists(select from public.profiles where id=owner_id);
  set local role service_role;
  result:=public.b_complete_patient_registration(owner_id,request_key,hash,'v1',fingerprint,registration,versions);
  registered_id:=(result->>'patientId')::uuid;
  carelink:=result->>'carelinkId';
  assert registered_id is not null and carelink like 'CL-%';
  assert (public.b_complete_patient_registration(owner_id,request_key,hash,'v1',fingerprint,registration,versions)->>'patientId')::uuid=registered_id,
    'same-owner retry returns the committed result';
  reset role;
  assert (select count(*)=1 from public.role_assignments where user_id=owner_id
    and role='patient' and status='active' and context_type is null and context_id is null);
  assert (select count(*)=1 from public.audit_logs where entity_id=registered_id and action='patient.registered');
  begin
    perform public.b_complete_patient_registration(owner_id,request_key,hash,'v1',sha256('changed'::bytea),registration,versions);
    raise exception 'changed fingerprint accepted';
  exception when sqlstate '22023' then assert sqlerrm='IDEMPOTENCY_CONFLICT'; end;
  begin
    perform public.b_complete_patient_registration(owner_id,request_key,hash,'v1',fingerprint,
      registration||'{"fullName":"Changed Name"}',versions);
    raise exception 'changed registration accepted';
  exception when sqlstate '22023' then assert sqlerrm='IDEMPOTENCY_CONFLICT'; end;
  begin
    perform public.b_complete_patient_registration(owner_id,request_key,sha256('wrong'::bytea),'v1',fingerprint,registration,versions);
    raise exception 'wrong identity accepted';
  exception when sqlstate '22023' then assert sqlerrm='IDEMPOTENCY_CONFLICT'; end;
  begin
    perform public.b_complete_patient_registration(owner_id,gen_random_uuid(),hash,'v1',fingerprint,registration,versions);
    raise exception 'different key accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  assert (select count(*)=1 from public.patients where user_id=owner_id and identity_hash=hash);
  assert (select full_name='Fictional Adult' and email='phase39-owner@carelink.invalid'
      and phone='+923000000042' from public.profiles where id=owner_id);
  assert (select identity_type='cnic' and date_of_birth='1990-05-14' and emergency_contact=registration->'emergencyContact'
      from public.b_patient_details where patient_id=registered_id);
  assert exists(select from public.b_health_profiles where patient_id=registered_id
    and emergency_contact=registration->'emergencyContact');
  assert (select count(*)=3 from public.consents where user_id=owner_id
    and (type,version) in (('terms','terms-test-v1'),('privacy','privacy-test-v1'),('emergency','emergency-test-v1')));
  assert exists(select from public.audit_logs where action='patient.registered' and entity_id=registered_id);

  -- A different account with the same digest receives only the generic failure.
  begin
    perform public.b_complete_patient_registration(other_id,request_key,hash,'v1',fingerprint,
      registration||jsonb_build_object('phone','+923000000044','email','phase39-other@carelink.invalid'),versions);
    raise exception 'duplicate identity accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  assert not exists(select from public.profiles where id=other_id);
  assert not exists(select from public.patients where user_id=other_id);

  -- Minor, unconfirmed phone, extra raw identity and partial consent are rejected atomically.
  begin
    perform public.b_complete_patient_registration(owner_id,request_key,hash,'v1',fingerprint,
      registration||jsonb_build_object('dateOfBirth',(current_date-interval '17 years')::date::text),versions);
    raise exception 'minor registration accepted';
  exception when sqlstate '22023' then assert sqlerrm='ADULT_ENROLLMENT_REQUIRED'; end;
  begin
    perform public.b_complete_patient_registration(owner_id,request_key,hash,'v1',fingerprint,
      registration||jsonb_build_object('identityNumber','fictional-raw-id'),versions);
    raise exception 'raw identity field accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  begin
    perform public.b_complete_patient_registration(owner_id,request_key,hash,'v1',fingerprint,
      registration||jsonb_build_object('consents',jsonb_build_object('terms',true,'privacy',true,'emergency',false)),versions);
    raise exception 'incomplete consent accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  update auth.users set phone_confirmed_at=null where id=other_id;
  begin
    perform public.b_complete_patient_registration(other_id,request_key,decode(repeat('b',64),'hex'),'v1',fingerprint,
      registration||jsonb_build_object('phone','+923000000044','email','phase39-other@carelink.invalid'),versions);
    raise exception 'unconfirmed Auth phone accepted';
  exception when insufficient_privilege then assert sqlerrm='REGISTRATION_NOT_CONFIRMED'; end;
  assert not exists(select from public.profiles where id=other_id), 'all rejected attempts roll back B writes';
end;
$b_registration_test$;

do $b_emergency_setup$
declare
  patient_user uuid:='39000000-0000-4000-8000-000000000001';
  doctor_user uuid:='39000000-0000-4000-8000-000000000002';
  hospital uuid:='39000000-0000-4000-8000-000000000003';
  patient uuid:='39000000-0000-4000-8000-000000000004';
  doctor uuid:='39000000-0000-4000-8000-000000000005';
  login uuid:='39000000-0000-4000-8000-000000000006';
  summary_session uuid:='39000000-0000-4000-8000-000000000007';
  shared_session uuid:='39000000-0000-4000-8000-000000000008';
  private_session uuid:='39000000-0000-4000-8000-000000000009';
  slot uuid:=gen_random_uuid();
  booking uuid:=gen_random_uuid();
  appointment_session uuid:='39000000-0000-4000-8000-000000000010';
  shared_lab uuid:='39000000-0000-4000-8000-000000000011';
  private_lab uuid:='39000000-0000-4000-8000-000000000012';
  private_imaging uuid:='39000000-0000-4000-8000-000000000013';
  private_diagnosis uuid:='39000000-0000-4000-8000-000000000014';
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (patient_user,'phase39-emergency-patient@carelink.invalid',now()),
    (doctor_user,'phase39-emergency-doctor@carelink.invalid',now());
  insert into auth.sessions(id,user_id) values(login,doctor_user);
  insert into public.profiles(id,full_name,email) values
    (patient_user,'Fictional Emergency Patient','phase39-emergency-patient@carelink.invalid'),
    (doctor_user,'Fictional Emergency Doctor','phase39-emergency-doctor@carelink.invalid');
  insert into public.hospitals(id,name,verification_status,account_status)
    values(hospital,'Fictional Emergency Hospital','approved','active');
  insert into public.patients(id,user_id,carelink_id,identity_hash)
    values(patient,patient_user,'CL-PHASE39-0042',sha256(convert_to('phase39-emergency-patient','UTF8')));
  insert into public.doctors(id,user_id,registration_number) values(doctor,doctor_user,'PHASE39-DOCTOR');
  insert into public.doctor_verifications(doctor_id,status,licence_path,degree_path)
    values(doctor,'approved','fictional/licence.pdf','fictional/degree.pdf');
  insert into public.doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,status)
    values(doctor,hospital,doctor_user,'approved');
  insert into public.role_assignments(user_id,role,status,context_type,context_id) values
    (patient_user,'patient','active',null,null),(doctor_user,'doctor','active','hospital',hospital);
  insert into carelink_private.logins(id,user_id,site,role,context_type,context_id,expires_at)
    values(login,doctor_user,'portal','doctor','hospital',hospital,now()+interval '2 hours');
  insert into public.b_patient_details(patient_id,date_of_birth,gender,identity_type,address,emergency_contact)
    values(patient,'1980-01-01','prefer_not_to_say','passport','Fictional address',
      '{"name":"Fictional Contact","relation":"Sibling","phone":"+923000000099"}');
  insert into public.b_health_profiles(patient_id,blood_group,allergies,chronic_conditions,patient_medications,devices)
    values(patient,'O-negative','[{"name":"Fictional allergy","severity":"severe"}]',
      '["Fictional condition"]','[{"name":"Fictional medicine"}]','["Fictional device"]');
  insert into public.b_medical_records(id,patient_id,record_type,record_source,event_date,title,payload,author_user_id,visibility,status)
    values(shared_lab,patient,'lab','lab_submitted',now(),'Fictional shared lab report','{"testName":"Fictional test","result":"Fictional result"}',patient_user,'shared','active'),
      (private_lab,patient,'lab','patient_uploaded',now(),'Fictional private lab report','{"testName":"Private test","result":"Private result"}',patient_user,'private','active'),
      (private_imaging,patient,'imaging','patient_uploaded',now(),'Fictional private imaging','{"bodyRegion":"Fictional region","finding":"Private finding"}',patient_user,'private','active'),
      (private_diagnosis,patient,'diagnosis','patient_uploaded',now(),'Fictional private diagnosis','{"name":"Private diagnosis"}',patient_user,'private','active');
  insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at)
    values(slot,doctor,hospital,now(),now()+interval '15 minutes');
  insert into public.appointments(id,slot_id,patient_id,doctor_id,location_id,visit_type,purpose)
    values(booking,slot,patient,doctor,hospital,'follow-up','Fictional visit');
  insert into public.access_sessions(id,doctor_user_id,patient_id,type,context_type,context_id,scope,private_category,
      started_at,last_activity_at,expires_at,login_id,appointment_id)
    values(summary_session,doctor_user,patient,'emergency','hospital',hospital,'summary',null,now()-interval '1 minute',now(),now()+interval '1 hour',login,null),
      (shared_session,doctor_user,patient,'emergency','hospital',hospital,'shared',null,now()-interval '1 minute',now(),now()+interval '1 hour',login,null),
      (private_session,doctor_user,patient,'emergency','hospital',hospital,'private','lab',now()-interval '1 minute',now(),now()+interval '1 hour',login,null),
      (appointment_session,doctor_user,patient,'appointment','hospital',hospital,'shared',null,now()-interval '1 minute',now(),now()+interval '1 hour',login,booking);
  insert into public.emergency_access_logs(session_id,category,reason,acknowledged_at)
    values(summary_session,'other','Fictional emergency reason long enough for validation',now()),
      (shared_session,'other','Fictional emergency reason long enough for validation',now()),
      (private_session,'other','Fictional emergency reason long enough for validation',now());
  update public.emergency_access_logs set private_reason='Fictional private lab access justification'
    where session_id=private_session;
end;
$b_emergency_setup$;

set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub','39000000-0000-4000-8000-000000000002',
  'session_id','39000000-0000-4000-8000-000000000006','role','authenticated')::text,true);
do $b_emergency_read_test$
declare v jsonb; d jsonb;
begin
  v:=public.b_get_emergency_view('39000000-0000-4000-8000-000000000007');
  assert v->>'level'='summary' and v->'records'='[]'::jsonb;
  assert v->'summary'->>'bloodGroup'='O-negative';
  assert v->'summary'->'allergies'->>0='Fictional allergy';
  assert v->'summary'->>'emergencyContact' like 'Fictional Contact%';
  begin
    perform public.b_get_emergency_record_detail('39000000-0000-4000-8000-000000000007',
      '39000000-0000-4000-8000-000000000011');
    raise exception 'summary session exposed a record';
  exception when insufficient_privilege then assert sqlerrm='FORBIDDEN'; end;

  v:=public.b_get_emergency_view('39000000-0000-4000-8000-000000000008');
  assert jsonb_array_length(v->'records')=1 and v->'records'->0->>'id'='39000000-0000-4000-8000-000000000011';
  d:=public.b_get_emergency_record_detail('39000000-0000-4000-8000-000000000008',
    '39000000-0000-4000-8000-000000000011');
  assert d->'record'->>'visibility'='shared' and jsonb_array_length(d->'facts')>0;
  begin
    perform public.b_get_emergency_record_detail('39000000-0000-4000-8000-000000000008',
      '39000000-0000-4000-8000-000000000012');
    raise exception 'shared session exposed a private record';
  exception when insufficient_privilege then assert sqlerrm='FORBIDDEN'; end;

  v:=public.b_get_emergency_view('39000000-0000-4000-8000-000000000009');
  assert jsonb_array_length(v->'records')=2, 'private access adds only the authorized lab category';
  assert exists(select from jsonb_array_elements(v->'records') x where x->>'id'='39000000-0000-4000-8000-000000000012');
  assert not exists(select from jsonb_array_elements(v->'records') x where x->>'id' in
    ('39000000-0000-4000-8000-000000000013','39000000-0000-4000-8000-000000000014'));
  d:=public.b_get_emergency_record_detail('39000000-0000-4000-8000-000000000009',
    '39000000-0000-4000-8000-000000000012');
  assert d->'record'->>'category'='lab' and jsonb_array_length(d->'facts')>0;
  begin
    perform public.b_get_emergency_record_detail('39000000-0000-4000-8000-000000000009',
      '39000000-0000-4000-8000-000000000013');
    raise exception 'wrong private category exposed';
  exception when insufficient_privilege then assert sqlerrm='FORBIDDEN'; end;
  begin
    perform public.b_get_emergency_view('39000000-0000-4000-8000-000000000010');
    raise exception 'appointment session accepted as emergency access';
  exception when raise_exception then assert sqlerrm='FORBIDDEN'; end;
end;
$b_emergency_read_test$;
reset role;
do $audit$
begin
  assert exists(select from public.audit_logs where action='emergency.summary_read'
    and actor_user_id='39000000-0000-4000-8000-000000000002' and entity_id='39000000-0000-4000-8000-000000000007');
  assert exists(select from public.audit_logs where action='emergency.record_read'
    and actor_user_id='39000000-0000-4000-8000-000000000002' and entity_id='39000000-0000-4000-8000-000000000012');
end;
$audit$;
rollback;
