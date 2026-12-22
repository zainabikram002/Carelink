-- Local fictional fixture, rolled back. Exercise the actual RPC under client roles.
begin;
create function pg_temp.activity_id(n int) returns uuid language sql immutable as $$
  select ('38000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.activity_claims(n int, login int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.activity_id(n),
    'session_id',pg_temp.activity_id(login),'role','authenticated')::text,true)::text
$$;

insert into auth.users(id) select pg_temp.activity_id(n) from generate_series(1,5) n;
insert into auth.sessions(id,user_id)
  select pg_temp.activity_id(100+n),pg_temp.activity_id(n) from generate_series(1,5) n;
insert into public.profiles(id,full_name,email)
  select pg_temp.activity_id(n),'Fictional activity '||n,'activity'||n||'@carelink.invalid' from generate_series(1,5) n;
insert into public.hospitals(id,name,verification_status,account_status)
  values(pg_temp.activity_id(30),'Fictional activity hospital','approved','active');
insert into public.role_assignments(user_id,role,status,context_type,context_id) values
  (pg_temp.activity_id(1),'patient','active',null,null),
  (pg_temp.activity_id(2),'patient','active',null,null),
  (pg_temp.activity_id(3),'doctor','active',null,null),
  (pg_temp.activity_id(4),'main_admin','active',null,null),
  (pg_temp.activity_id(5),'patient','active',null,null);
insert into public.patients(id,user_id,carelink_id,identity_hash)
  select pg_temp.activity_id(40+n),pg_temp.activity_id(n),'CL-ACTIVITY-'||n,sha256(convert_to('activity-'||n,'UTF8'))
  from unnest(array[1,2,5]) n;
insert into public.doctors(id,user_id,registration_number)
  values(pg_temp.activity_id(33),pg_temp.activity_id(3),'FICTIONAL-ACTIVITY');
insert into public.doctor_verifications(doctor_id,status,licence_path,degree_path)
  values(pg_temp.activity_id(33),'approved','fictional/licence.pdf','fictional/degree.pdf');
insert into public.doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,status)
  values(pg_temp.activity_id(33),pg_temp.activity_id(30),pg_temp.activity_id(3),'approved');
insert into carelink_private.logins(id,user_id,site,role,context_type,context_id,expires_at)
  values
  (pg_temp.activity_id(101),pg_temp.activity_id(1),'portal','patient',null,null,now()+interval '1 hour'),
  (pg_temp.activity_id(102),pg_temp.activity_id(2),'portal','patient',null,null,now()+interval '1 hour'),
  (pg_temp.activity_id(103),pg_temp.activity_id(3),'portal','doctor','hospital',pg_temp.activity_id(30),now()+interval '2 hours'),
  (pg_temp.activity_id(104),pg_temp.activity_id(4),'admin','main_admin',null,null,now()+interval '1 hour'),
  (pg_temp.activity_id(105),pg_temp.activity_id(5),'portal','patient',null,null,now()+interval '1 hour');

-- Existing C scheduling and session tables are used only for fixtures.
insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at)
  values(pg_temp.activity_id(60),pg_temp.activity_id(33),pg_temp.activity_id(30),now(),now()+interval '15 minutes');
insert into public.appointments(id,slot_id,patient_id,doctor_id,location_id,visit_type,purpose)
  values(pg_temp.activity_id(61),pg_temp.activity_id(60),pg_temp.activity_id(41),pg_temp.activity_id(33),pg_temp.activity_id(30),'follow-up','fictional fixture');
insert into public.access_sessions(id,doctor_user_id,patient_id,type,context_type,context_id,scope,
  started_at,last_activity_at,expires_at,ended_at,login_id,appointment_id)
values
 (pg_temp.activity_id(70),pg_temp.activity_id(3),pg_temp.activity_id(41),'appointment','hospital',pg_temp.activity_id(30),'shared',
  now()-interval '2 minutes',now()-interval '1 minute',now()+interval '1 hour',null,pg_temp.activity_id(103),pg_temp.activity_id(61)),
 (pg_temp.activity_id(71),pg_temp.activity_id(3),pg_temp.activity_id(41),'emergency','hospital',pg_temp.activity_id(30),'summary',
  now()-interval '40 minutes',now()-interval '36 minutes',now()+interval '1 hour',null,pg_temp.activity_id(103),null),
 (pg_temp.activity_id(72),pg_temp.activity_id(3),pg_temp.activity_id(42),'emergency','hospital',pg_temp.activity_id(30),'summary',
  now()-interval '1 minute',now(),now()+interval '1 hour',null,pg_temp.activity_id(103),null),
 (pg_temp.activity_id(73),pg_temp.activity_id(3),pg_temp.activity_id(41),'emergency','hospital',pg_temp.activity_id(30),'summary',
  now()-interval '1 hour',now()-interval '55 minutes',now()-interval '20 minutes',now()-interval '54 minutes',pg_temp.activity_id(103),null);

-- Append via the owner-only audited path, not direct client writes.
select public.log_audit('patient.record_read','record',pg_temp.activity_id(n),
  jsonb_build_object('sessionId',pg_temp.activity_id(70),'workplaceId',pg_temp.activity_id(30)),
  pg_temp.activity_id(3),'doctor') from unnest(array[80,80,81]) n;
select public.log_audit('patient.chart_read','patient',pg_temp.activity_id(41),
  jsonb_build_object('sessionId',pg_temp.activity_id(70),'workplaceId',pg_temp.activity_id(30)),pg_temp.activity_id(3),'doctor');
select public.log_audit('file.url_issued','record_attachment',pg_temp.activity_id(82),
  jsonb_build_object('sessionId',pg_temp.activity_id(70),'workplaceId',pg_temp.activity_id(30)),pg_temp.activity_id(3),'doctor');
select public.log_audit('patient.record_read','record',pg_temp.activity_id(83),
  jsonb_build_object('sessionId',pg_temp.activity_id(72),'workplaceId',pg_temp.activity_id(30)),pg_temp.activity_id(3),'doctor');

set local role authenticated;
do $$
declare a jsonb;
begin
  perform pg_temp.activity_claims(1,101);
  a:=public.a_get_my_access_activity();
  assert jsonb_array_length(a)=3, 'Own sessions only';
  assert a->0->>'id'=pg_temp.activity_id(70)::text;
  assert a->0->>'doctor'='Fictional activity 3' and a->0->>'organization'='Fictional activity hospital';
  assert a->0->>'type'='appointment' and a->0->>'openedCount'='2';
  assert a->0->'endedAt'='null'::jsonb;
  assert a->1->>'type'='emergency' and a->1->>'openedCount'='0';
  assert (a->1->>'endedAt')::timestamptz=now()-interval '21 minutes', 'Idle deadline rather than false active';
  assert (a->2->>'endedAt')::timestamptz=now()-interval '54 minutes', 'Explicit closure retained';
  assert (select count(*) from jsonb_object_keys(a->0))=7, 'Only approved metadata projection';
  perform pg_temp.activity_claims(2,102);
  a:=public.a_get_my_access_activity();
  assert jsonb_array_length(a)=1 and a->0->>'id'=pg_temp.activity_id(72)::text;
  assert a->0->>'openedCount'='1';
  perform pg_temp.activity_claims(5,105);
  assert public.a_get_my_access_activity()='[]'::jsonb, 'Actual no activity';
  perform pg_temp.activity_claims(1,102);
  begin perform public.a_get_my_access_activity(); raise exception 'Mismatched login allowed';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED'; end;
  for n in 3..4 loop
    perform pg_temp.activity_claims(n,100+n);
    begin perform public.a_get_my_access_activity(); raise exception 'Wrong role allowed';
    exception when raise_exception then assert sqlerrm='FORBIDDEN'; end;
  end loop;
  perform set_config('request.jwt.claims','{}',true);
  begin perform public.a_get_my_access_activity(); raise exception 'Missing login allowed';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED'; end;
end $$;
reset role;
update public.profiles set account_status='suspended' where id=pg_temp.activity_id(5);
set local role authenticated;
do $$ begin
  perform pg_temp.activity_claims(5,105);
  begin perform public.a_get_my_access_activity(); raise exception 'Suspended patient allowed';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED'; end;
end $$;
reset role;
do $$ begin
  assert not has_function_privilege('anon','public.a_get_my_access_activity()','execute');
  assert not has_function_privilege('service_role','public.a_get_my_access_activity()','execute');
  assert has_function_privilege('authenticated','public.a_get_my_access_activity()','execute');
  assert not has_table_privilege('authenticated','public.audit_logs','select');
end $$;
rollback;
