-- Local rollback-only fixture; verify the real RPC with actual role grants.
begin;
create function pg_temp.cw(n int) returns uuid language sql immutable as $$
  select ('38100000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.cw_claims(n int, login int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.cw(n),
    'session_id',pg_temp.cw(login),'role','authenticated')::text,true)::text
$$;
insert into auth.users(id) select pg_temp.cw(n) from generate_series(1,5) n;
insert into auth.sessions(id,user_id) select pg_temp.cw(100+n),pg_temp.cw(n) from generate_series(1,5) n;
insert into public.profiles(id,full_name,email)
  select pg_temp.cw(n),'Workspace fixture '||n,'cw'||n||'@carelink.invalid' from generate_series(1,5) n;
insert into public.hospitals(id,name,verification_status,account_status) values
  (pg_temp.cw(20),'Approved hospital','approved','active'),
  (pg_temp.cw(21),'Pending affiliation hospital','approved','active'),
  (pg_temp.cw(22),'Disabled hospital','approved','inactive'),
  (pg_temp.cw(23),'Unverified hospital','pending','inactive');
insert into public.doctors(id,user_id,registration_number) values
  (pg_temp.cw(30),pg_temp.cw(1),'CW-TEST-1'),(pg_temp.cw(31),pg_temp.cw(2),'CW-TEST-2');
insert into public.doctor_profiles(doctor_id,qualification,specialty,years_experience)
  values(pg_temp.cw(30),'Fictional qualification','Fictional specialty',12);
insert into public.doctor_verifications(doctor_id,status,licence_path,degree_path) values
  (pg_temp.cw(30),'approved','private/evidence-1.pdf','private/degree-1.pdf'),
  (pg_temp.cw(31),'pending','private/evidence-2.pdf','private/degree-2.pdf');
insert into public.role_assignments(user_id,role,status,context_type,context_id) values
  (pg_temp.cw(1),'doctor','active',null,null),(pg_temp.cw(2),'doctor','active',null,null),
  (pg_temp.cw(3),'patient','active',null,null),(pg_temp.cw(4),'main_admin','active',null,null),
  (pg_temp.cw(5),'hospital_admin','active','hospital',pg_temp.cw(20));
insert into public.doctor_hospital_affiliations(id,doctor_id,hospital_id,initiated_by,status,note) values
  (pg_temp.cw(40),pg_temp.cw(30),pg_temp.cw(20),pg_temp.cw(1),'approved',null),
  (pg_temp.cw(41),pg_temp.cw(30),pg_temp.cw(21),pg_temp.cw(5),'pending','Fictional reviewer note'),
  (pg_temp.cw(42),pg_temp.cw(30),pg_temp.cw(22),pg_temp.cw(1),'approved',null),
  (pg_temp.cw(43),pg_temp.cw(31),pg_temp.cw(20),pg_temp.cw(2),'approved',null);
insert into public.private_clinic_applications(id,doctor_id,payload,status) values
  (pg_temp.cw(50),pg_temp.cw(30),'{"name":"Own pending clinic","address":"Private fixture address"}','pending'),
  (pg_temp.cw(51),pg_temp.cw(31),'{"name":"Other doctor clinic application"}','approved');
insert into public.clinic_locations(id,doctor_id,application_id,name,verification_status,account_status) values
  (pg_temp.cw(52),pg_temp.cw(31),pg_temp.cw(51),'Other doctor clinic','approved','active');
insert into carelink_private.logins(id,user_id,site,role,context_type,context_id,expires_at) values
  (pg_temp.cw(101),pg_temp.cw(1),'portal','doctor',null,null,now()+interval '1 hour'),
  (pg_temp.cw(102),pg_temp.cw(2),'portal','doctor',null,null,now()+interval '1 hour'),
  (pg_temp.cw(103),pg_temp.cw(3),'portal','patient',null,null,now()+interval '1 hour'),
  (pg_temp.cw(104),pg_temp.cw(4),'admin','main_admin',null,null,now()+interval '1 hour'),
  (pg_temp.cw(105),pg_temp.cw(5),'admin','hospital_admin','hospital',pg_temp.cw(20),now()+interval '1 hour');
set local role authenticated;
do $$
declare w jsonb; r jsonb;
begin
  perform pg_temp.cw_claims(1,101);
  w:=public.c_get_my_doctor_workspace();
  assert w->>'doctorId'=pg_temp.cw(30)::text and w->>'userId'=pg_temp.cw(1)::text;
  assert w#>>'{profile,registrationNumber}'='CW-TEST-1';
  assert w#>>'{profile,qualification}'='Fictional qualification' and w#>>'{profile,yearsExperience}'='12';
  assert jsonb_array_length(w->'locations')=1 and w#>>'{locations,0,id}'=pg_temp.cw(20)::text;
  assert jsonb_array_length(w->'hospitals')=2;
  assert jsonb_array_length(w#>'{profile,requests}')=4;
  select x into r from jsonb_array_elements(w#>'{profile,requests}') x where x->>'id'=pg_temp.cw(41)::text;
  assert r->>'requestedBy'='hospital' and r->'inviteAccepted'='false'::jsonb;
  assert w::text not like '%private/evidence%' and w::text not like '%Private fixture address%'
    and w::text not like '%Other doctor%' and w::text not like '%CW-TEST-2%';
  perform pg_temp.cw_claims(2,102);
  w:=public.c_get_my_doctor_workspace();
  assert w#>>'{profile,licenceStatus}'='pending' and w#>'{profile,qualification}'='null'::jsonb;
  assert w->'locations'='[]'::jsonb and jsonb_array_length(w#>'{profile,requests}')=2;
  for n in 3..5 loop
    perform pg_temp.cw_claims(n,100+n);
    begin perform public.c_get_my_doctor_workspace(); raise exception 'Wrong role allowed';
    exception when raise_exception then assert sqlerrm='FORBIDDEN'; end;
  end loop;
  perform pg_temp.cw_claims(1,102);
  begin perform public.c_get_my_doctor_workspace(); raise exception 'Wrong login allowed';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED'; end;
end $$;
reset role;
-- Approval must be reflected by actual server state, not by the browser.
update public.private_clinic_applications set status='approved' where id=pg_temp.cw(50);
insert into public.clinic_locations(id,doctor_id,application_id,name,verification_status,account_status)
  values(pg_temp.cw(53),pg_temp.cw(30),pg_temp.cw(50),'Own approved clinic','approved','active');
set local role authenticated;
do $$ begin
  perform pg_temp.cw_claims(1,101);
  assert jsonb_array_length(public.c_get_my_doctor_workspace()->'locations')=2;
end $$;
reset role;
update public.doctor_hospital_affiliations set status='suspended' where id=pg_temp.cw(40);
set local role authenticated;
do $$ declare w jsonb; begin
  perform pg_temp.cw_claims(1,101);
  w:=public.c_get_my_doctor_workspace();
  assert jsonb_array_length(w->'locations')=1 and w#>>'{locations,0,id}'=pg_temp.cw(53)::text;
end $$;
reset role;
update public.profiles set account_status='suspended' where id=pg_temp.cw(1);
set local role authenticated;
do $$ begin
  perform pg_temp.cw_claims(1,101);
  begin perform public.c_get_my_doctor_workspace(); raise exception 'Suspended doctor allowed';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED'; end;
end $$;
reset role;
do $$ begin
  assert not has_function_privilege('anon','public.c_get_my_doctor_workspace()','execute');
  assert not has_function_privilege('service_role','public.c_get_my_doctor_workspace()','execute');
  assert has_function_privilege('authenticated','public.c_get_my_doctor_workspace()','execute');
  assert not has_table_privilege('authenticated','public.doctor_verifications','select');
  assert not has_table_privilege('authenticated','public.doctor_profiles','select');
end $$;
rollback;
