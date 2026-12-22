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
  values(pg_temp.uid(33),'approved','demo','demo');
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
update auth.users set phone='+923000000042',phone_confirmed_at=now() where id=pg_temp.uid(1);
update public.profiles set phone='+923000000042' where id=pg_temp.uid(1);
select pg_temp.bind(3,'portal','doctor'),pg_temp.bind(1,'portal','patient');
set local role authenticated;
do $$
declare r jsonb; sid uuid; v jsonb;
  args jsonb:=jsonb_build_object('ctx',jsonb_build_object('type','hospital','id',pg_temp.uid(30)),
    'category','other','acknowledged',true,'reason','Fictional emergency declaration');
begin
  perform pg_temp.claims(1);
  begin
    perform public.a_match_emergency_identity('CL-TEST-1','+923000000042');
    raise exception 'patient bypass';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  perform pg_temp.claims(3);
  perform public.switch_role_context('doctor','hospital',pg_temp.uid(30));
  assert public.a_match_emergency_identity('CL-TEST-1',null)->>'code'='IDENTITY_MISMATCH';
  r:=public.a_match_emergency_identity('CL-TEST-1','+923000000042');
  assert r ? 'patientRef' and r->>'patientRef'<>pg_temp.uid(41)::text and not (r ? 'patientId');
  begin
    perform public.a_open_emergency(r);
    raise exception 'declaration bypass';
  exception when raise_exception then assert sqlerrm='VALIDATION_FAILED'; end;
  reset role;
  insert into public.platform_settings(key,value) values ('access_idle_minutes','3'),('emergency_minutes','30');
  assert carelink_private.a_runtime_limit('access_idle_minutes')=15;
  assert carelink_private.a_runtime_limit('emergency_minutes')=120;
  insert into carelink_private.a_runtime_policy_approvals values ('access_idle_minutes',1,15),('emergency_minutes',1,120);
  set local role authenticated;
  sid:=(public.a_open_emergency(args||r)->>'id')::uuid;
  v:=public.a_recover_emergency(sid);
  assert v->>'patientRef'=pg_temp.uid(41)::text and v->>'status'='active';
  begin
    perform public.a_open_emergency(args||r);
    raise exception 'replay';
  exception when raise_exception then assert sqlerrm='IDENTITY_MISMATCH'; end;
  reset role;
  assert (select expires_at-started_at=interval '30 minutes' from public.access_sessions where id=sid);
  assert (v->>'expiresAt')::timestamptz between clock_timestamp()+interval '170 seconds' and clock_timestamp()+interval '181 seconds';
  update public.platform_settings set value='120' where key='emergency_minutes';
  assert (select expires_at<statement_timestamp()+interval '31 minutes' from public.access_sessions where id=sid);
  update public.access_sessions set scope='private',private_category='lab' where id=sid;
  assert not public.has_private_emergency_access(sid,pg_temp.uid(41),'lab');
  update public.emergency_access_logs set private_reason='Fictional justification for private lab' where session_id=sid;
  assert public.has_private_emergency_access(sid,pg_temp.uid(41),'lab');
  assert not public.has_private_emergency_access(sid,pg_temp.uid(41),'imaging');
  perform pg_temp.claims(1);
  assert not carelink_private.a_emergency_category_allowed(sid,pg_temp.uid(41),pg_temp.uid(30),'lab');
  perform pg_temp.claims(3);
  set local role authenticated;
  reset role;
  update public.access_sessions set started_at=statement_timestamp()-interval '4 minutes',
    last_activity_at=statement_timestamp()-interval '4 minutes' where id=sid;
  assert not (select carelink_private.usable(a) from public.access_sessions a where a.id=sid);
  begin
    update public.platform_settings set value='15' where key='access_idle_minutes';
    raise exception 'revived expired access';
  exception when raise_exception then assert sqlerrm='INVALID_TRANSITION'; end;
  perform carelink_private.a_reap_sessions();
  update public.platform_settings set value='15' where key='access_idle_minutes';
  assert not (select carelink_private.usable(a) from public.access_sessions a where a.id=sid);
  set local role authenticated;
  v:=public.a_recover_emergency(sid);
  assert v->>'status'='closed' and not (v ? 'patientRef') and v->>'noteStatus'='required';
  for i in 1..4 loop
    assert public.a_match_emergency_identity('CL-TEST-1','+923000000043')->>'code'='IDENTITY_MISMATCH';
  end loop;
  assert public.a_match_emergency_identity('CL-TEST-1','+923000000042')->>'code'='RATE_LIMITED';
end $$;
reset role;
do $$ begin
  assert (select count(*)=1 from public.security_flags where kind='emergency_identity_limit');
end $$;
rollback;
