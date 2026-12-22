-- Disposable local integration test for B trusted registration and emergency reads.
begin;
do $b_registration_test$
declare
  owner_id uuid:=gen_random_uuid();
  other_id uuid:=gen_random_uuid();
  patient_id uuid;
  carelink text;
  result jsonb;
  hash bytea:=decode(repeat('a',64),'hex');
  registration jsonb:=jsonb_build_object(
    'fullName','Fictional Adult','dateOfBirth','1990-05-14','gender','prefer_not_to_say',
    'identityType','cnic','phone','+923000000042','address','Fictional address',
    'emergencyContact',jsonb_build_object('name','Fictional Contact','relation','Sibling','phone','+923000000043'),
    'consents',jsonb_build_object('terms',true,'privacy',true,'emergency',true));
  versions jsonb:='{"terms":"terms-test-v1","privacy":"privacy-test-v1","emergency":"emergency-test-v1"}'::jsonb;
begin
  assert not has_function_privilege('anon','public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)','EXECUTE');
  assert not has_function_privilege('authenticated','public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)','EXECUTE');
  assert has_function_privilege('service_role','public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)','EXECUTE');
  insert into auth.users(id,email,email_confirmed_at,phone,phone_confirmed_at) values
    (owner_id,'phase39-owner@carelink.invalid',now(),'+923000000042',now()),
    (other_id,'phase39-other@carelink.invalid',now(),'+923000000044',now());
  result:=public.b_complete_patient_registration(owner_id,hash,registration,versions);
  patient_id:=(result->>'patientId')::uuid;
  carelink:=result->>'carelinkId';
  assert patient_id is not null and carelink like 'CL-%';
  assert (public.b_complete_patient_registration(owner_id,hash,registration,versions)->>'patientId')::uuid=patient_id,
    'same-owner retry returns the committed result';
  assert (select count(*)=1 from public.patients where user_id=owner_id and identity_hash=hash);
  assert (select full_name='Fictional Adult' and email='phase39-owner@carelink.invalid'
      and phone='+923000000042' from public.profiles where id=owner_id);
  assert (select identity_type='cnic' and date_of_birth='1990-05-14' and emergency_contact=registration->'emergencyContact'
      from public.b_patient_details where patient_id=patient_id);
  assert exists(select from public.b_health_profiles where patient_id=patient_id
    and emergency_contact=registration->'emergencyContact');
  assert (select count(*)=3 from public.consents where user_id=owner_id
    and (type,version) in (('terms','terms-test-v1'),('privacy','privacy-test-v1'),('emergency','emergency-test-v1')));
  assert exists(select from public.audit_logs where action='patient.registered' and entity_id=patient_id);

  -- A different account with the same digest receives only the generic failure.
  begin
    perform public.b_complete_patient_registration(other_id,hash,
      registration||jsonb_build_object('phone','+923000000044'),versions);
    raise exception 'duplicate identity accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  assert not exists(select from public.profiles where id=other_id);
  assert not exists(select from public.patients where user_id=other_id);

  -- Minor, unconfirmed phone, extra raw identity and partial consent are rejected atomically.
  begin
    perform public.b_complete_patient_registration(owner_id,hash,
      registration||jsonb_build_object('dateOfBirth',(current_date-interval '17 years')::date::text),versions);
    raise exception 'minor registration accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  begin
    perform public.b_complete_patient_registration(owner_id,hash,
      registration||jsonb_build_object('identityNumber','fictional-raw-id'),versions);
    raise exception 'raw identity field accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  begin
    perform public.b_complete_patient_registration(owner_id,hash,
      registration||jsonb_build_object('consents',jsonb_build_object('terms',true,'privacy',true,'emergency',false)),versions);
    raise exception 'incomplete consent accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
  update auth.users set phone_confirmed_at=null where id=other_id;
  begin
    perform public.b_complete_patient_registration(other_id,decode(repeat('b',64),'hex'),
      registration||jsonb_build_object('phone','+923000000044'),versions);
    raise exception 'unconfirmed Auth phone accepted';
  exception when sqlstate '22023' then assert sqlerrm='REGISTRATION_UNAVAILABLE'; end;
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
  insert into public.access_sessions(id,doctor_user_id,patient_id,type,context_type,context_id,scope,private_category,
      started_at,last_activity_at,expires_at,login_id)
    values(summary_session,doctor_user,patient,'emergency','hospital',hospital,'summary',null,now()-interval '1 minute',now(),now()+interval '1 hour',login),
      (shared_session,doctor_user,patient,'emergency','hospital',hospital,'shared',null,now()-interval '1 minute',now(),now()+interval '1 hour',login),
      (private_session,doctor_user,patient,'emergency','hospital',hospital,'private','lab',now()-interval '1 minute',now(),now()+interval '1 hour',login),
      (appointment_session,doctor_user,patient,'appointment','hospital',hospital,'shared',null,now()-interval '1 minute',now(),now()+interval '1 hour',login);
  insert into public.emergency_access_logs(session_id,category,reason,acknowledged_at)
    values(summary_session,'other','Fictional emergency reason long enough for validation',now()),
      (shared_session,'other','Fictional emergency reason long enough for validation',now()),
      (private_session,'other','Fictional emergency reason long enough for validation',now());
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
  assert exists(select from public.audit_logs where action='emergency.summary_read');
  assert exists(select from public.audit_logs where action='emergency.record_read');
end;
$b_emergency_read_test$;
reset role;
rollback;
