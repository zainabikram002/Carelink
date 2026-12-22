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
 if op='read' then perform public.a_list_hospital_emergency_updates(target);
 else perform public.a_mark_hospital_emergency_update_read(target); end if;
 raise exception 'Unexpected emergency update authorization';
exception when raise_exception then
 if sqlerrm not in ('FORBIDDEN','UNAUTHENTICATED') then raise; end if;
end $$;
insert into auth.users(id) select pg_temp.hu(n) from generate_series(1,7) n;
insert into auth.sessions(id,user_id) select pg_temp.hu(100+n),pg_temp.hu(n) from generate_series(1,7) n;
insert into auth.sessions(id,user_id) values(pg_temp.hu(113),pg_temp.hu(3)),(pg_temp.hu(111),pg_temp.hu(1));
insert into public.profiles(id,full_name,email)
 select pg_temp.hu(n),'Emergency update fixture '||n,'hu'||n||'@carelink.invalid' from generate_series(1,7) n;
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
set local role authenticated;
select pg_temp.hu_claims(3,103);
select pg_temp.hu_denied('read');
reset role;
do $$ begin
  assert not exists(select from carelink_private.a_emergency_delivery_gate where enabled);
  assert not has_table_privilege('authenticated','carelink_private.a_hospital_emergency_updates','SELECT');
  assert not has_function_privilege('service_role','public.a_list_hospital_emergency_updates(uuid)','EXECUTE');
end $$;
update carelink_private.a_emergency_delivery_gate set enabled=true;
set local role authenticated;
do $$
declare token text; ref jsonb; sid uuid; item uuid; page jsonb; ctx uuid:=pg_temp.hu(21);
begin
  perform pg_temp.hu_claims(2,102);
  token:=public.issue_health_card_token(pg_temp.hu(40))->>'token';
  perform pg_temp.hu_denied('read');
  perform pg_temp.hu_claims(1,101);
  perform pg_temp.hu_denied('read');
  ref:=public.resolve_health_card_token(token);
  sid:=(public.a_open_emergency(ref||jsonb_build_object('ctx',jsonb_build_object('type','hospital','id',ctx),
    'category','other','acknowledged',true,'reason','Fictional confidential emergency'))::jsonb->>'id')::uuid;
  assert sid is not null;
  perform pg_temp.hu_claims(3,103);
  page:=public.a_list_hospital_emergency_updates();
  assert page->>'hospitalId'=ctx::text and jsonb_array_length(page->'updates')=1;
  assert (page->'updates'->0)-array['id','type','createdAt','read']='{}'::jsonb;
  assert page->'updates'->0->>'type'='emergency.open';
  item:=(page->'updates'->0->>'id')::uuid;
  assert jsonb_array_length(public.a_list_hospital_emergency_updates(item)->'updates')=0;
  assert public.a_mark_hospital_emergency_update_read(item);
  assert public.a_mark_hospital_emergency_update_read(item);
  assert (public.a_list_hospital_emergency_updates()->'updates'->0->>'read')::boolean;
  perform pg_temp.hu_claims(3,113);
  assert public.a_list_hospital_emergency_updates()->'updates'='[]'::jsonb;
  perform pg_temp.hu_denied('read',item);
  perform pg_temp.hu_denied('mark',item);
  perform pg_temp.hu_claims(6,106);
  perform pg_temp.hu_denied('mark',item);
  assert not (public.a_list_hospital_emergency_updates()->'updates'->0->>'read')::boolean;
  perform pg_temp.hu_claims(7,107);
  perform pg_temp.hu_denied('read');
end $$;
reset role;
do $$ begin
  assert (select count(*)=2 from carelink_private.a_hospital_emergency_updates);
  assert not exists(select from public.notifications where user_id in (pg_temp.hu(3),pg_temp.hu(6)));
  assert (select count(*)=1 from public.audit_logs where action='hospital.emergency_update_read');
end $$;
update public.profiles set account_status='suspended' where id=pg_temp.hu(6);
set local role authenticated;
select pg_temp.hu_claims(6,106);
select pg_temp.hu_denied('read');
reset role;
update public.role_assignments set status='inactive' where user_id=pg_temp.hu(3) and context_id=pg_temp.hu(21);
set local role authenticated;
select pg_temp.hu_claims(3,103);
select pg_temp.hu_denied('read');
reset role;
rollback;
