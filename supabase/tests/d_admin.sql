-- Run as migration owner after all A migrations in a disposable test database. Each fixture
-- uses a separate Auth session and tests execute with the actual database grants.
begin;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
create function pg_temp.claims(n int) returns void language sql as $$
  select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.uid(n),
    'session_id',pg_temp.uid(100+n),'role','authenticated')::text,true)::text
$$;

insert into auth.users (id) select pg_temp.uid(n) from generate_series(1,9) n;
insert into auth.sessions (id,user_id) select pg_temp.uid(100+n),pg_temp.uid(n) from generate_series(1,9) n;
insert into public.profiles (id,full_name,email)
  select pg_temp.uid(n),'Test ' || n,'demo' || n || '@carelink.invalid' from generate_series(1,9) n;
insert into public.hospitals (id,name,verification_status,account_status)
values (pg_temp.uid(30),'Test City','approved','active'), (pg_temp.uid(31),'Test Central','approved','active');
insert into public.laboratories (id,name,verification_status,account_status)
values (pg_temp.uid(32),'Lab','approved','active');
insert into public.role_assignments (user_id,role,status,context_type,context_id) values
  (pg_temp.uid(1),'patient','active',null,null), (pg_temp.uid(2),'patient','active',null,null),
  (pg_temp.uid(3),'doctor','active',null,null), (pg_temp.uid(3),'patient','active',null,null),
  (pg_temp.uid(3),'main_admin','active',null,null),
  (pg_temp.uid(4),'hospital_admin','active','hospital',pg_temp.uid(30)),
  (pg_temp.uid(5),'main_admin','active',null,null),
  (pg_temp.uid(6),'lab_staff','active','laboratory',pg_temp.uid(32)),
  (pg_temp.uid(7),'patient','active',null,null), (pg_temp.uid(8),'patient','inactive',null,null),
  (pg_temp.uid(9),'patient','active',null,null);
update profiles set account_status='suspended' where id=pg_temp.uid(7);
insert into public.doctors(id,user_id,registration_number) values (pg_temp.uid(33),pg_temp.uid(3),'TEST');
insert into public.doctor_verifications(doctor_id,status,licence_path,degree_path)
  values(pg_temp.uid(33),'pending','demo','demo');
insert into public.doctor_hospital_affiliations(doctor_id,hospital_id,initiated_by,status)
  values(pg_temp.uid(33),pg_temp.uid(30),pg_temp.uid(3),'approved');
insert into public.patients(id,user_id,carelink_id,identity_hash)
  select pg_temp.uid(40+n),pg_temp.uid(n),'CL-TEST-' || n,sha256(convert_to(n::text,'UTF8'))
  from generate_series(1,3) n;
create function pg_temp.bind(n int, website text, wanted public.user_role) returns jsonb
language plpgsql as $$
declare reservation jsonb;
begin
  reservation := public.a_begin_login('demo' || n || '@carelink.invalid',website,wanted);
  if reservation ? 'code' then return reservation; end if;
  return public.a_finish_login((reservation->>'attempt')::uuid,pg_temp.uid(n),pg_temp.uid(100+n));
end $$;
insert into role_assignments(user_id,role,status,context_type,context_id)
 values(pg_temp.uid(9),'hospital_admin','active','hospital',pg_temp.uid(31));
-- Simulate the trusted registration caller without creating an application login.
insert into doctors(id,user_id,registration_number) values(pg_temp.uid(34),pg_temp.uid(8),'TEST-D');
insert into role_assignments(user_id,role,status) values(pg_temp.uid(8),'doctor','active');
insert into doctor_verifications(doctor_id,status,licence_path,degree_path)
 values(pg_temp.uid(34),'approved','demo','demo');
insert into hospitals(id,name,verification_status,account_status) values
 (pg_temp.uid(35),'Unverified','pending','active'), (pg_temp.uid(36),'Inactive','approved','inactive');
do $$
declare rid uuid; n int; client_role text;
begin
 foreach client_role in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(client_role,'carelink_private.d_enroll_affiliation(uuid,uuid,text)','EXECUTE')
     then raise exception 'enrollment exposed to %',client_role; end if;
 end loop;
 foreach n in array array[35,36,37] loop
   begin
     perform carelink_private.d_enroll_affiliation(pg_temp.uid(34),pg_temp.uid(n),'ENT');
     raise exception 'ineligible hospital accepted';
   exception when others then if sqlerrm <> 'VALIDATION_FAILED' then raise; end if; end;
 end loop;
 rid := carelink_private.d_enroll_affiliation(pg_temp.uid(34),pg_temp.uid(30),' ENT ');
 if not exists(select from doctor_hospital_affiliations where id=rid and initiated_by=pg_temp.uid(8)
   and status='pending' and info->>'department'='ENT') then raise exception 'incorrect enrollment'; end if;
 if public.has_doctor_privilege(pg_temp.uid(34),'hospital',pg_temp.uid(30)) then
   raise exception 'pending enrollment granted clinical privileges';
 end if;
 if not exists(select from notifications where entity_id=rid and user_id=pg_temp.uid(4))
   or exists(select from notifications where entity_id=rid and user_id=pg_temp.uid(9))
   or not exists(select from audit_logs where entity_id=rid and actor_user_id=pg_temp.uid(8))
   then raise exception 'incorrect registration recipients'; end if;
 begin
   perform carelink_private.d_enroll_affiliation(pg_temp.uid(34),pg_temp.uid(30),'ENT');
   raise exception 'duplicate enrollment';
 exception when others then if sqlerrm <> 'DUPLICATE_ACTIVE_REQUEST' then raise; end if; end;
 begin
   perform carelink_private.d_enroll_affiliation(pg_temp.uid(34),pg_temp.uid(31),' ');
   raise exception 'empty department';
 exception when others then if sqlerrm <> 'VALIDATION_FAILED' then raise; end if; end;
end $$;
select pg_temp.bind(3,'portal','doctor'),pg_temp.bind(4,'admin','hospital_admin'),
 pg_temp.bind(5,'admin','main_admin'),pg_temp.bind(9,'admin','hospital_admin');
insert into public.security_flags(id,kind,resolved_at) values
 (pg_temp.uid(801),'emergency_review',null),
 (pg_temp.uid(802),'emergency_review',now());
set local role authenticated;
do $$
declare r uuid; c uuid;
begin
 perform pg_temp.claims(3);
 r := (submit_affiliation_request(pg_temp.uid(31),'{}')->>'id')::uuid;
 begin
  perform submit_affiliation_request(pg_temp.uid(31),'{}');
  raise exception 'duplicate accepted';
 exception when others then if sqlerrm <> 'DUPLICATE_ACTIVE_REQUEST' then raise; end if; end;
 c := (submit_clinic_application('{"name":"Demo clinic"}')->>'id')::uuid;
 perform pg_temp.claims(4);
 if not exists(select from jsonb_array_elements(d_dashboard('queue')) q where q->>'doctorId'=pg_temp.uid(34)::text and q->>'department'='ENT' and q->>'status'='pending') then raise exception 'missing scheduling metadata'; end if;
 if exists(select from jsonb_array_elements(d_dashboard('queue')) q where q ?| array['info','payload','licence_path','degree_path','patientId']) then raise exception 'private fields exposed'; end if;
 begin
  perform d_directory('people'); raise exception 'account directory leaked';
 exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
 -- A hospital queue is an affiliation summary, never a document transport.
 if exists (
   select from jsonb_array_elements(d_dashboard('queue')) q
   where q->>'kind' is distinct from 'affiliation'
      or q - array['id','name','kind','status','invitation','doctorId','department',
                   'registration','licence','createdAt']::text[] <> '{}'::jsonb
 ) then raise exception 'unexpected hospital verification fields'; end if;
 begin
   perform add_investigation_note('security_flag',pg_temp.uid(801),'Outside scope');
   raise exception 'hospital wrote an investigation note';
 exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
 begin
   perform d_dashboard('emergency');
   raise exception 'hospital read platform emergency feed';
 exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
 if exists(select from d_feed_signal) then raise exception 'hospital sees signal'; end if;
 if d_dashboard('queue')::text like '%'||r||'%' then raise exception 'queue leaked'; end if;
 perform d_dashboard('hospital');
 begin
  perform review_affiliation(r,'approve','');
  raise exception 'wrong hospital';
 exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
 perform pg_temp.claims(9);
 perform review_affiliation(r,'request_info','More details');
 perform pg_temp.claims(3);
 perform respond_affiliation_info(r,'{"department":"ENT"}');
 perform withdraw_request('affiliation',r);
 perform pg_temp.claims(9);
 r := (invite_doctor(pg_temp.uid(31),'demo3@carelink.invalid')->>'id')::uuid;
 perform pg_temp.claims(3);
 perform accept_hospital_invite(r);
 perform pg_temp.claims(5);
 if not exists(select from d_feed_signal) then raise exception 'main admin cannot monitor'; end if;
 perform d_directory('people'),d_directory('hospital'),d_directory('laboratory'),d_directory('flags');
 perform d_dashboard('platform'),d_dashboard('activity'),d_dashboard('emergency'),d_dashboard('queue');
 -- A case listing must not distribute preview credentials or storage paths.
 if exists (
   select from jsonb_array_elements(d_dashboard('queue')) q
   where q - array['id','kind','name','status','createdAt']::text[] <> '{}'::jsonb
 ) then raise exception 'unexpected main admin verification fields'; end if;
 if not exists(select from jsonb_array_elements(d_directory('flags')) f where
   f->>'id'=pg_temp.uid(801)::text and f->>'status'='open') or
   exists(select from jsonb_array_elements(d_directory('flags')) f where
   f->>'id'=pg_temp.uid(802)::text or f - array['id','name','status']::text[] <> '{}'::jsonb)
 then raise exception 'unsafe flag listing'; end if;
 begin
   perform add_investigation_note('security_flag',pg_temp.uid(802),'Closed case');
   raise exception 'closed flag accepted a note';
 exception when others then if sqlerrm <> 'VALIDATION_FAILED' then raise; end if; end;
 perform add_investigation_note('security_flag',pg_temp.uid(801),'Reviewed notification timing');
 if exists(select from jsonb_array_elements(d_dashboard('activity')) a where
   a - array['id','actorUserId','action','createdAt']::text[] <> '{}'::jsonb)
 then raise exception 'unexpected activity content'; end if;
 perform review_clinic_application(c,'approve','');
 perform review_clinic_application(c,'suspend','Review needed');
 perform review_clinic_application(c,'reinstate','Review completed');
 if (verify_audit_chain(null,null)->>'intact')::boolean is not true then raise exception 'broken audit'; end if;
end $$;
reset role;
do $$ begin
 if not exists(select from investigation_notes where entity_id=pg_temp.uid(801)
   and author_user_id=pg_temp.uid(5) and note='Reviewed notification timing')
 then raise exception 'missing scoped investigation note'; end if;
 if not exists(select from clinic_locations where name='Demo clinic' and account_status='active') then
 raise exception 'clinic missing'; end if;
end $$;
rollback;
