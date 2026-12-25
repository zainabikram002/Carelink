-- Rollback-only integration of C's exact-grant actions with actual A/B/C bridges.
begin;
create function pg_temp.cc(n int) returns uuid language sql immutable as $$
  select ('38200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.cc_claims(n int, login int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.cc(n),
    'session_id',pg_temp.cc(login),'role','authenticated')::text,true)::text
$$;
create function pg_temp.cc_denied(p int,s int,a text,body jsonb) returns void language plpgsql as $$
begin
  perform public.c_appointment_clinical_action(pg_temp.cc(p),pg_temp.cc(s),a,body);
  raise exception 'Unexpected clinical authorization';
exception when insufficient_privilege or raise_exception then
  if sqlerrm not in ('FORBIDDEN','NO_ACTIVE_SESSION','NOT_VERIFIED','ACCESS_EXPIRED') then raise; end if;
end $$;
insert into auth.users(id) select pg_temp.cc(n) from generate_series(1,4) n;
insert into auth.sessions(id,user_id) select pg_temp.cc(100+n),pg_temp.cc(n) from generate_series(1,4) n;
insert into public.profiles(id,full_name,email)
  select pg_temp.cc(n),'Clinical fixture '||n,'cc'||n||'@carelink.invalid' from generate_series(1,4) n;
insert into public.hospitals(id,name,verification_status,account_status)
  values(pg_temp.cc(20),'Fictional hospital','approved','active');
insert into public.doctors(id,user_id,registration_number) values(pg_temp.cc(30),pg_temp.cc(1),'CLINICAL-FIXTURE');
insert into public.doctor_verifications(doctor_id,status,licence_path,degree_path)
  values(pg_temp.cc(30),'approved','fixture/licence.pdf','fixture/degree.pdf');
insert into public.doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,status)
  values(pg_temp.cc(30),pg_temp.cc(20),pg_temp.cc(1),'approved');
insert into public.role_assignments(user_id,role,status,context_type,context_id) values
  (pg_temp.cc(1),'doctor','active',null,null),(pg_temp.cc(2),'patient','active',null,null),
  (pg_temp.cc(3),'patient','active',null,null),(pg_temp.cc(4),'main_admin','active',null,null);
insert into public.patients(id,user_id,carelink_id,identity_hash) values
  (pg_temp.cc(42),pg_temp.cc(2),'CL-CC-42',sha256(convert_to('cc42','UTF8'))),
  (pg_temp.cc(43),pg_temp.cc(3),'CL-CC-43',sha256(convert_to('cc43','UTF8')));
insert into carelink_private.logins(id,user_id,site,role,context_type,context_id,expires_at) values
  (pg_temp.cc(101),pg_temp.cc(1),'portal','doctor','hospital',pg_temp.cc(20),now()+interval '1 hour'),
  (pg_temp.cc(102),pg_temp.cc(2),'portal','patient',null,null,now()+interval '1 hour'),
  (pg_temp.cc(103),pg_temp.cc(3),'portal','patient',null,null,now()+interval '1 hour'),
  (pg_temp.cc(104),pg_temp.cc(4),'admin','main_admin',null,null,now()+interval '1 hour');
insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at)
  select pg_temp.cc(50+n),pg_temp.cc(30),pg_temp.cc(20),now()+make_interval(hours=>n),now()+make_interval(hours=>n,mins=>30)
    from generate_series(1,3) n;
insert into public.appointments(id,slot_id,patient_id,doctor_id,location_id,visit_type,purpose) values
  (pg_temp.cc(61),pg_temp.cc(51),pg_temp.cc(42),pg_temp.cc(30),pg_temp.cc(20),'Consultation','Fixture'),
  (pg_temp.cc(62),pg_temp.cc(52),pg_temp.cc(42),pg_temp.cc(30),pg_temp.cc(20),'Consultation','Fixture'),
  (pg_temp.cc(63),pg_temp.cc(53),pg_temp.cc(43),pg_temp.cc(30),pg_temp.cc(20),'Consultation','Fixture');
-- Two usable grants for the same doctor/patient, plus another patient.
-- The A bridge selects the newest; a stale chart must NOT write through it.
insert into public.access_sessions(id,doctor_user_id,patient_id,login_id,appointment_id,type,context_type,context_id,scope,started_at,last_activity_at,expires_at) values
  (pg_temp.cc(71),pg_temp.cc(1),pg_temp.cc(42),pg_temp.cc(101),pg_temp.cc(61),'appointment','hospital',pg_temp.cc(20),'shared',now()-interval '4 minutes',now(),now()+interval '24 hours'),
  (pg_temp.cc(72),pg_temp.cc(1),pg_temp.cc(42),pg_temp.cc(101),pg_temp.cc(62),'appointment','hospital',pg_temp.cc(20),'shared',now()-interval '2 minutes',now(),now()+interval '24 hours'),
  (pg_temp.cc(73),pg_temp.cc(1),pg_temp.cc(43),pg_temp.cc(101),pg_temp.cc(63),'appointment','hospital',pg_temp.cc(20),'shared',now()-interval '1 minute',now(),now()+interval '24 hours');
insert into public.b_medical_records(id,patient_id,record_type,record_source,event_date,title,author_user_id,visibility,review_status,payload) values
  (pg_temp.cc(81),pg_temp.cc(42),'imaging','patient_uploaded',now(),'Own scan',pg_temp.cc(2),'shared','unreviewed','{"description":"Fictional original"}'),
  (pg_temp.cc(82),pg_temp.cc(43),'lab','patient_uploaded',now(),'Other patient report',pg_temp.cc(3),'shared','unreviewed','{}'),
  (pg_temp.cc(83),pg_temp.cc(42),'lab','patient_uploaded',now(),'Private report',pg_temp.cc(2),'private','unreviewed','{}');
insert into public.b_record_attachments(storage_bucket,record_id,object_path,file_mime,file_bytes,file_sha256)
  select 'medical-files',pg_temp.cc(n),'fixture/'||n||'.pdf','application/pdf',5,repeat('8',64) from generate_series(81,83) n;

set local role authenticated;
do $$
declare consultation uuid; diagnosis uuid; review jsonb;
  draft jsonb:='{"date":"2026-12-22","chiefComplaint":"Fictional complaint","findings":"Sample","examination":"Sample","assessment":"Sample","plan":"Sample"}';
begin
  perform pg_temp.cc_claims(1,101);
  perform pg_temp.cc_denied(42,71,'consultation',draft);
  perform pg_temp.cc_denied(42,73,'consultation',draft);
  perform pg_temp.cc_denied(42,71,'active_medications','{}');
  perform pg_temp.cc_denied(42,72,'report_review',jsonb_build_object('recordId',pg_temp.cc(82),'remarks','Wrong patient'));
  perform pg_temp.cc_denied(42,72,'report_review',jsonb_build_object('recordId',pg_temp.cc(83),'remarks','Private'));
  consultation:=(public.c_appointment_clinical_action(pg_temp.cc(42),pg_temp.cc(72),'consultation',draft)->>'id')::uuid;
  assert consultation is not null;
  diagnosis:=(public.c_appointment_clinical_action(pg_temp.cc(42),pg_temp.cc(72),'diagnosis',
    jsonb_build_object('date','2026-12-22','name','Fictional diagnosis','description','Sample','consultationId',consultation))->>'id')::uuid;
  assert diagnosis is not null;
  review:=public.c_appointment_clinical_action(pg_temp.cc(42),pg_temp.cc(72),'report_review',
    jsonb_build_object('recordId',pg_temp.cc(81),'remarks','Fictional review'));
  assert review->>'recordId' is not null;
  assert public.c_appointment_clinical_action(pg_temp.cc(42),pg_temp.cc(72),'active_medications','{}')='[]'::jsonb;
  begin
    perform public.c_appointment_clinical_action(pg_temp.cc(42),pg_temp.cc(72),'prescription','{}');
    raise exception 'Prescription gate not preserved';
  exception when invalid_parameter_value then assert sqlerrm='VALIDATION_FAILED'; end;
  perform pg_temp.cc_claims(2,102);
  perform pg_temp.cc_denied(42,72,'consultation',draft);
  perform pg_temp.cc_claims(4,104);
  perform pg_temp.cc_denied(42,72,'active_medications','{}');
  perform pg_temp.cc_claims(1,101);
  perform public.end_access_session(pg_temp.cc(72));
  perform pg_temp.cc_denied(42,72,'consultation',draft);
  perform pg_temp.cc_denied(42,72,'active_medications','{}');
end $$;
reset role;
-- An expired/inactive underlying appointment grant is rejected, not revived.
update public.access_sessions set last_activity_at=now()-interval '16 minutes' where id=pg_temp.cc(71);
set local role authenticated;
select pg_temp.cc_claims(1,101);
select pg_temp.cc_denied(42,71,'active_medications','{}');
reset role;
do $$
begin
  assert (select count(*)=2 from public.b_medical_records where author_user_id=pg_temp.cc(1) and record_type in ('consultation','diagnosis'));
  assert (select count(*)=1 from public.report_reviews where source_record_id=pg_temp.cc(81) and patient_id=pg_temp.cc(42));
  assert (select payload='{"description":"Fictional original"}'::jsonb and review_status='reviewed_by_doctor' from public.b_medical_records where id=pg_temp.cc(81));
  assert (select count(*)=3 from public.b_record_attachments where record_id in (pg_temp.cc(81),pg_temp.cc(82),pg_temp.cc(83)) and file_sha256=repeat('8',64));
  assert not has_function_privilege('anon','public.c_appointment_clinical_action(uuid,uuid,text,jsonb)','EXECUTE');
  assert not has_function_privilege('service_role','public.c_appointment_clinical_action(uuid,uuid,text,jsonb)','EXECUTE');
  assert has_function_privilege('authenticated','public.c_appointment_clinical_action(uuid,uuid,text,jsonb)','EXECUTE');
end $$;
rollback;
