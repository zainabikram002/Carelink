-- Adapted from D 092e486 with reactivation, receipt and numeric checks.
-- Disposable Phase 3.9 DB only. Set carelink.test_case before running (see PHASE39R_D.md).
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
select pg_temp.bind(6,'portal','lab_staff');
select pg_temp.bind(4,'admin','hospital_admin'),pg_temp.bind(5,'admin','main_admin');
insert into public.security_flags(id,kind) values(pg_temp.uid(801),'emergency_review');
insert into auth.sessions(id,user_id) values(pg_temp.uid(205),pg_temp.uid(5));
do $$
declare
  scenario text:=current_setting('carelink.test_case');
  challenge uuid;
  receipt jsonb;
  op jsonb;
begin
  if scenario='policy' then
    op:=jsonb_build_object('kind','policy_version','policyType','terms','expectedVersion',null,
      'version','fixture-v1','contentSha256',repeat('a',64),'reason','Fictional publication');
  elsif scenario='setting' then
    insert into public.platform_settings(key,value) values('login_attempts','5');
    op:='{"kind":"platform_setting","key":"login_attempts","expectedValue":5,"value":4,"reason":"Tighten login limit"}';
  elsif scenario='flag' then
    op:=jsonb_build_object('kind','investigation_close','flagId',pg_temp.uid(801),
      'expectedResolvedAt',null,'reason','Review completed');
  elsif scenario in ('hospital','laboratory','stale','expired') then
    op:=jsonb_build_object('kind','organization_status',
      'organizationType',case when scenario='laboratory' then 'laboratory' else 'hospital' end,
      'organizationId',pg_temp.uid(case when scenario='laboratory' then 32 else 30 end),
      'expectedStatus','active','status','suspended','reason','Fictional suspension');
  else raise exception 'Unknown scenario'; end if;

  set local role authenticated;
  perform pg_temp.claims(4);
  begin
    perform public.a_prepare_admin_operation(op);
    raise exception 'Hospital admin prepared a protected operation';
  exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
  perform pg_temp.claims(5);
  perform public.a_admin_get_operation_policies();
  perform public.a_admin_get_investigation(pg_temp.uid(801));
  if scenario='setting' then
    begin
      perform public.a_prepare_admin_operation(op||'{"value":6}');
      raise exception 'out-of-bounds value accepted';
    exception when raise_exception then assert sqlerrm='VALIDATION_FAILED',sqlerrm; end;
  end if;
  challenge:=(public.a_prepare_admin_operation(op)->>'operationId')::uuid;
  reset role;
  -- Simulate a second verified Auth login in the disposable database only.
  insert into carelink_private.logins(id,user_id,site,role,expires_at,created_at)
    values(pg_temp.uid(205),pg_temp.uid(5),'admin','main_admin',now()+interval '10 minutes',clock_timestamp());
  if scenario='expired' then
    update carelink_private.a_admin_operation_challenges
      set created_at=now()-interval '10 minutes',expires_at=now()-interval '5 minutes' where id=challenge;
  elsif scenario='stale' then
    update hospitals set account_status='suspended' where id=pg_temp.uid(30);
  end if;
  set local role service_role;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  begin
    receipt:=public.a_confirm_admin_operation(pg_temp.uid(105),pg_temp.uid(205),challenge);
  exception when others then
    if (scenario='expired' and sqlerrm='REAUTH_REQUIRED') or
       (scenario='stale' and sqlerrm='INVALID_TRANSITION') then return; end if;
    raise;
  end;
  assert scenario not in ('expired','stale');
  assert receipt->>'ok'='true' and receipt->>'operationId'=challenge::text;
  begin
    perform public.a_confirm_admin_operation(pg_temp.uid(105),pg_temp.uid(205),challenge);
    raise exception 'Replayed challenge';
  exception when insufficient_privilege then assert sqlerrm='REAUTH_REQUIRED'; end;
  reset role;
  assert exists(select from carelink_private.a_admin_operation_challenges c
    where c.id=challenge and c.result=receipt->'result' and c.consumed_at is not null);
  if scenario='policy' then
    assert receipt->'result'->>'version'='fixture-v1';
    assert exists(select from carelink_private.a_enrollment_policy_versions where policy_type='terms'
      and version='fixture-v1' and is_current and content_sha256=decode(repeat('a',64),'hex'));
  elsif scenario='setting' then
    assert (select value='4'::jsonb from public.platform_settings where key='login_attempts');
    assert exists(select from public.audit_logs where action='platform_setting.changed');
  elsif scenario='flag' then
    perform pg_temp.claims(5);
    set local role authenticated;
    assert public.a_admin_get_investigation(pg_temp.uid(801))->'notes'->0->>'note'='Review completed';
  else
    assert exists(select from carelink_private.logins
      where id=pg_temp.uid(case when scenario='hospital' then 104 else 106 end) and ended_at is not null);
    insert into auth.sessions(id,user_id) values(pg_temp.uid(305),pg_temp.uid(5));
    perform pg_temp.claims(5);
    set local role authenticated;
    challenge:=(public.a_prepare_admin_operation(op||'{"status":"active","expectedStatus":"suspended"}')->>'operationId')::uuid;
    reset role;
    insert into carelink_private.logins(id,user_id,site,role,expires_at,created_at)
      values(pg_temp.uid(305),pg_temp.uid(5),'admin','main_admin',now()+interval '10 minutes',clock_timestamp());
    set local role service_role;
    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    receipt:=public.a_confirm_admin_operation(pg_temp.uid(105),pg_temp.uid(305),challenge);
    assert receipt->'result'->>'status'='active';
    reset role;
    assert exists(select from carelink_private.logins
      where id=pg_temp.uid(case when scenario='hospital' then 104 else 106 end) and ended_at is not null);
  end if;
end $$;
rollback;
