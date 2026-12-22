-- Rollback-only fixture: real booking RPCs, two hospitals, one clinic,
-- two eligible recipients, an inactive recipient and a dual-hospital login.
begin;
create function pg_temp.hu(n int) returns uuid language sql immutable as $$
 select ('39000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.hu_claims(n int, login int) returns void language sql as $$
 select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.hu(n),
   'session_id',pg_temp.hu(login),'role','authenticated')::text,true)::text
$$;
create function pg_temp.hu_denied(op text, target uuid default null) returns void language plpgsql as $$
begin
 if op='read' then perform public.c_list_hospital_booking_updates(target);
 else perform public.c_mark_hospital_booking_update_read(target); end if;
 raise exception 'Unexpected booking update authorization';
exception when raise_exception then
 if sqlerrm not in ('FORBIDDEN','UNAUTHENTICATED') then raise; end if;
end $$;
insert into auth.users(id) select pg_temp.hu(n) from generate_series(1,7) n;
insert into auth.sessions(id,user_id) select pg_temp.hu(100+n),pg_temp.hu(n) from generate_series(1,7) n;
insert into auth.sessions(id,user_id) values(pg_temp.hu(113),pg_temp.hu(3)),(pg_temp.hu(111),pg_temp.hu(1));
insert into public.profiles(id,full_name,email)
 select pg_temp.hu(n),'Booking update fixture '||n,'hu'||n||'@carelink.invalid' from generate_series(1,7) n;
update public.profiles set account_status='suspended' where id=pg_temp.hu(5);
insert into public.hospitals(id,name,verification_status,account_status) values
 (pg_temp.hu(21),'Fictional A','approved','active'),(pg_temp.hu(22),'Fictional B','approved','active');
insert into public.doctors(id,user_id,registration_number) values(pg_temp.hu(30),pg_temp.hu(1),'HU-TEST');
insert into public.doctor_verifications(doctor_id,status,licence_path,degree_path)
 values(pg_temp.hu(30),'approved','fixture/licence.pdf','fixture/degree.pdf');
insert into public.doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,status)
 select pg_temp.hu(30),pg_temp.hu(n),pg_temp.hu(1),'approved' from generate_series(21,22) n;
insert into public.private_clinic_applications(id,doctor_id,payload,status) values
 (pg_temp.hu(23),pg_temp.hu(30),'{}','approved');
insert into public.clinic_locations(id,doctor_id,application_id,name,verification_status,account_status) values
 (pg_temp.hu(24),pg_temp.hu(30),pg_temp.hu(23),'Fictional clinic','approved','active');
insert into public.role_assignments(user_id,role,status,context_type,context_id) values
 (pg_temp.hu(1),'doctor','active',null,null),(pg_temp.hu(2),'patient','active',null,null),
 (pg_temp.hu(3),'hospital_admin','active','hospital',pg_temp.hu(21)),
 (pg_temp.hu(3),'hospital_admin','active','hospital',pg_temp.hu(22)),
 (pg_temp.hu(4),'hospital_admin','active','hospital',pg_temp.hu(22)),
 (pg_temp.hu(5),'hospital_admin','active','hospital',pg_temp.hu(21)),
 (pg_temp.hu(6),'hospital_admin','active','hospital',pg_temp.hu(21)),
 (pg_temp.hu(7),'main_admin','active',null,null);
insert into public.patients(id,user_id,carelink_id,identity_hash) values
 (pg_temp.hu(40),pg_temp.hu(2),'CL-HU-40',sha256(convert_to('HU40','UTF8')));
insert into carelink_private.logins(id,user_id,site,role,context_type,context_id,expires_at) values
 (pg_temp.hu(101),pg_temp.hu(1),'portal','doctor','hospital',pg_temp.hu(21),now()+interval '1 hour'),
 (pg_temp.hu(111),pg_temp.hu(1),'portal','doctor','hospital',pg_temp.hu(22),now()+interval '1 hour'),
 (pg_temp.hu(102),pg_temp.hu(2),'portal','patient',null,null,now()+interval '1 hour'),
 (pg_temp.hu(103),pg_temp.hu(3),'admin','hospital_admin','hospital',pg_temp.hu(21),now()+interval '1 hour'),
 (pg_temp.hu(113),pg_temp.hu(3),'admin','hospital_admin','hospital',pg_temp.hu(22),now()+interval '1 hour'),
 (pg_temp.hu(104),pg_temp.hu(4),'admin','hospital_admin','hospital',pg_temp.hu(22),now()+interval '1 hour'),
 (pg_temp.hu(105),pg_temp.hu(5),'admin','hospital_admin','hospital',pg_temp.hu(21),now()+interval '1 hour'),
 (pg_temp.hu(106),pg_temp.hu(6),'admin','hospital_admin','hospital',pg_temp.hu(21),now()+interval '1 hour'),
 (pg_temp.hu(107),pg_temp.hu(7),'admin','main_admin',null,null,now()+interval '1 hour');
insert into public.appointment_slots(id,doctor_id,location_id,starts_at,ends_at)
 select pg_temp.hu(50+n),pg_temp.hu(30),pg_temp.hu(case n when 2 then 22 when 3 then 24 else 21 end),
   now()+make_interval(days=>n+1),now()+make_interval(days=>n+1,hours=>1)
 from generate_series(1,4) n;
set local role authenticated;
do $$ declare a uuid; b uuid; page jsonb; event_a uuid; event_b uuid;
begin
 perform pg_temp.hu_claims(2,102);
 a:=(public.book_appointment(pg_temp.hu(51),pg_temp.hu(40),'Consultation','Private purpose')->>'id')::uuid;
 b:=(public.book_appointment(pg_temp.hu(52),pg_temp.hu(40),'Consultation','Private purpose')->>'id')::uuid;
 perform public.book_appointment(pg_temp.hu(53),pg_temp.hu(40),'Consultation','Private clinic purpose');
 perform pg_temp.hu_denied('read');
 perform public.cancel_appointment(a,'Private cancellation reason');
 perform pg_temp.hu_claims(1,111);
 perform public.set_appointment_outcome(b,'completed');
 perform pg_temp.hu_claims(1,101);
 perform pg_temp.hu_denied('read');
 perform pg_temp.hu_claims(3,103);
 page:=public.c_list_hospital_booking_updates();
 assert page->>'hospitalId'=pg_temp.hu(21)::text;
 assert jsonb_array_length(page->'updates')=2;
 assert not (page->>'hasMore')::boolean;
 assert (select bool_and((select count(*) from jsonb_object_keys(x))=4 and
   x ?& array['id','type','createdAt','read']) from jsonb_array_elements(page->'updates') x);
 assert (page->'updates'->0->>'type')='cancelled';
 event_a:=(page->'updates'->0->>'id')::uuid;
 assert public.c_mark_hospital_booking_update_read(event_a);
 assert public.c_mark_hospital_booking_update_read(event_a);
 assert (public.c_list_hospital_booking_updates()->'updates'->0->>'read')::boolean;
 assert jsonb_array_length(public.c_list_hospital_booking_updates(event_a)->'updates')=1;
 perform pg_temp.hu_claims(3,113);
 page:=public.c_list_hospital_booking_updates();
 assert page->>'hospitalId'=pg_temp.hu(22)::text;
 assert jsonb_array_length(page->'updates')=2;
 event_b:=(page->'updates'->0->>'id')::uuid;
 assert event_a<>event_b;
 perform pg_temp.hu_denied('read',event_a);
 perform pg_temp.hu_denied('mark',event_a);
 perform pg_temp.hu_claims(4,104);
 assert jsonb_array_length(public.c_list_hospital_booking_updates()->'updates')=2;
 perform pg_temp.hu_denied('mark',event_b);
 perform pg_temp.hu_claims(6,106);
 assert jsonb_array_length(public.c_list_hospital_booking_updates()->'updates')=2;
 assert not (public.c_list_hospital_booking_updates()->'updates'->0->>'read')::boolean;
 perform pg_temp.hu_claims(5,105);
 perform pg_temp.hu_denied('read');
 perform pg_temp.hu_claims(7,107);
 perform pg_temp.hu_denied('read');
 perform pg_temp.hu_claims(2,102);
 -- Any booking and delivery rolled back together, including an error after the write.
 begin
   perform public.book_appointment(pg_temp.hu(54),pg_temp.hu(40),'Consultation','Rollback fixture');
   raise exception 'ROLLBACK_FIXTURE';
 exception when raise_exception then assert sqlerrm='ROLLBACK_FIXTURE'; end;
end $$;
reset role;
do $$ begin
 assert (select count(*)=8 from carelink_private.c_hospital_booking_updates);
 assert (select count(*)=0 from carelink_private.c_hospital_booking_updates where recipient_user_id=pg_temp.hu(5));
 assert (select count(*)=1 from carelink_private.c_hospital_booking_updates where read_at is not null);
 assert (select count(*)=1 from public.audit_logs where action='hospital.booking_update_read');
 assert (select count(*)=0 from public.appointments where slot_id=pg_temp.hu(54));
 assert not has_table_privilege('authenticated','carelink_private.c_hospital_booking_updates','SELECT');
 assert not has_function_privilege('anon','public.c_list_hospital_booking_updates(uuid)','EXECUTE');
 assert not has_function_privilege('service_role','public.c_mark_hospital_booking_update_read(uuid)','EXECUTE');
end $$;
update public.role_assignments set status='inactive' where user_id=pg_temp.hu(3) and context_id=pg_temp.hu(21);
set local role authenticated;
select pg_temp.hu_claims(3,103);
select pg_temp.hu_denied('read');
reset role;
rollback;
