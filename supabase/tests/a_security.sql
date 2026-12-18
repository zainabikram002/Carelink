-- Run as migration owner after a_auth in a disposable test database. Each fixture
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

set local role service_role;
do $$
declare result jsonb;
begin
  assert pg_temp.bind(1,'admin','patient')->>'code' = 'UNAUTHENTICATED';
  assert pg_temp.bind(1,'admin','main_admin')->>'code' = 'UNAUTHENTICATED';
  assert pg_temp.bind(7,'portal','patient')->>'code' = 'ACCOUNT_SUSPENDED';
  assert pg_temp.bind(8,'portal','patient')->>'code' = 'UNAUTHENTICATED';
  for i in 1..5 loop
    result := public.a_begin_login('demo9@carelink.invalid','portal','patient');
    assert result ? 'attempt';
    assert public.a_finish_login((result->>'attempt')::uuid,null,null)->>'code' = 'UNAUTHENTICATED';
  end loop;
  assert pg_temp.bind(9,'portal','patient')->>'code' = 'RATE_LIMITED';
  assert pg_temp.bind(1,'portal','patient')->>'ok' = 'true';
  assert pg_temp.bind(2,'portal','patient')->>'ok' = 'true';
  assert pg_temp.bind(3,'portal','doctor')->>'ok' = 'true';
  assert pg_temp.bind(4,'admin','hospital_admin')->>'ok' = 'true';
  assert pg_temp.bind(5,'admin','main_admin')->>'ok' = 'true';
  assert pg_temp.bind(6,'portal','lab_staff')->>'ok' = 'true';
end $$;
reset role;
do $$
begin
  assert exists(select from audit_logs where actor_user_id=pg_temp.uid(7) and action='auth.login_blocked');
  assert not has_function_privilege('authenticated','public.a_begin_login(text,text,user_role)','EXECUTE');
  assert not has_function_privilege('authenticated','public.a_finish_login(uuid,uuid,uuid)','EXECUTE');
  assert not has_function_privilege('anon','public.a_session_state(text,boolean)','EXECUTE');
  assert not has_function_privilege('authenticated','public.log_audit(text,text,uuid,jsonb,uuid,user_role)','EXECUTE');
  assert not has_function_privilege('authenticated','public.notify(uuid,text,text,text,text,uuid,text)','EXECUTE');
  assert not has_table_privilege('authenticated','public.audit_logs','SELECT, INSERT, UPDATE, DELETE');
end $$;
select public.notify(pg_temp.uid(1),'test','New item','See your inbox','sample',null,'event1');
select public.notify(pg_temp.uid(1),'test','New item','See your inbox','sample',null,'event1');
select public.notify(pg_temp.uid(2),'test','New item','See your inbox','sample',null,'event1');
update public.notifications set id=pg_temp.uid(51) where user_id=pg_temp.uid(2);

set local role authenticated;
do $$
begin
  perform pg_temp.claims(8);
  assert (select count(*) from public.profiles) = 0, 'Unbound JWT';
  begin
    perform public.resolve_active_role('patient');
    raise exception 'Direct Auth login granted app access';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED',sqlerrm; end;
  perform pg_temp.claims(1);
  assert (select count(*) from public.profiles) = 1;
  assert (select count(*) from public.notifications) = 1;
  begin
    perform public.mark_notification_read(pg_temp.uid(51));
    raise exception 'Cross-account notification update';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform public.mark_all_notifications_read();
  assert (select count(*) from public.notifications where read_at is not null) = 1;
  perform public.record_consent(pg_temp.uid(1),'privacy','v6');
  perform public.record_consent(pg_temp.uid(1),'privacy','v6');
  assert (select count(*) from public.consents) = 1;
  perform pg_temp.claims(2);
  assert (select count(*) from public.consents) = 0;
  assert (select count(*) from public.notifications where read_at is null) = 1;
  perform pg_temp.claims(3);
  assert public.a_session_state('portal',true)->'active'->>'role' = 'doctor';
  assert not (public.a_session_state('portal')->'roles' ? 'main_admin');
  begin
    perform public.switch_role_context('main_admin',null,null);
    raise exception 'Wrong-site role switch';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  begin
    perform public.switch_role_context('doctor','hospital',pg_temp.uid(30));
    raise exception 'Pending licence';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(4);
  begin
    perform public.switch_role_context('hospital_admin','hospital',pg_temp.uid(31));
    raise exception 'Tenant switch';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(6);
  assert public.resolve_active_role('lab_staff')->>'ctxType' = 'laboratory';
  begin
    perform public.verify_audit_chain(null,null);
    raise exception 'Audit check without admin';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
end $$;
reset role;
update public.doctor_verifications set status = 'approved' where doctor_id = pg_temp.uid(33);
set local role authenticated;
select pg_temp.claims(3);
select public.switch_role_context('doctor','hospital',pg_temp.uid(30));
reset role;

update public.doctor_hospital_affiliations set status='suspended' where doctor_id=pg_temp.uid(33);
update carelink_private.logins set expires_at=now()-interval '1 second' where user_id=pg_temp.uid(1);
update public.profiles set account_status='suspended' where id=pg_temp.uid(2);
delete from auth.sessions where user_id=pg_temp.uid(6);
set local role authenticated;
do $$
declare i int;
begin
  foreach i in array array[1,2,3,6] loop
    perform pg_temp.claims(i);
    assert (select count(*) from public.profiles) = 0;
  end loop;
  perform pg_temp.claims(4);
  perform public.a_end_login();
  assert (select count(*) from public.profiles) = 0;
  perform pg_temp.claims(5);
  assert public.verify_audit_chain(null,null)->>'intact'='true';
end $$;
reset role;
-- Deliberate tamper by the test owner only, rolled back with the whole test.
update public.audit_logs set metadata='{"modified":true}' where chain_position =
  (select min(chain_position) from public.audit_logs);
set local role authenticated;
do $$ begin
  assert public.verify_audit_chain(null,null)->>'intact'='false';
end $$;
reset role;
rollback;
