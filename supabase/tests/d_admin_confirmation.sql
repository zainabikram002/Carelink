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
  if scenario='bounds' then
    -- A 155100 only. Prepare challenges without committing any settings.
    declare
      rule record;
      candidate int;
      op jsonb;
      rules jsonb;
    begin
      insert into public.platform_settings(key,value) values
        ('access_idle_minutes','2'),('emergency_minutes','2'),('login_attempts','2'),('evidence_mib','2');
      set local role authenticated;
      perform pg_temp.claims(4);
      begin
        perform public.a_admin_get_operation_settings();
        raise exception 'Hospital Admin can read settings';
      exception when others then if sqlerrm <> 'FORBIDDEN' then raise; end if; end;
      perform pg_temp.claims(5);
      rules:=public.a_admin_get_operation_settings();
      assert jsonb_array_length(rules)=4;
      for rule in select * from (values ('access_idle_minutes',15),('emergency_minutes',120),
        ('login_attempts',5),('evidence_mib',10)) r(key,cap)
      loop
        assert rules @> jsonb_build_array(jsonb_build_object('key',rule.key,'min',1,'max',rule.cap,'value',2));
        op:=jsonb_build_object('kind','platform_setting','key',rule.key,
          'expectedValue',2,'reason','Disposable boundary check');
        foreach candidate in array array[0,1,rule.cap,rule.cap+1] loop
          begin
            perform public.a_prepare_admin_operation(op || jsonb_build_object('value',candidate));
            assert candidate in (1,rule.cap);
          exception when raise_exception then
            assert sqlerrm='VALIDATION_FAILED' and candidate in (0,rule.cap+1),sqlerrm;
          end;
        end loop;
      end loop;
    end;
    return;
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
  if scenario='flag' then
    assert receipt->'result'=jsonb_build_object('flagId',pg_temp.uid(801),'resolved',true);
    perform pg_temp.claims(5);
    set local role authenticated;
    assert public.a_admin_get_investigation(pg_temp.uid(801))->>'resolvedAt' is not null;
    assert public.a_admin_get_investigation(pg_temp.uid(801))->'notes'->0->>'note'='Review completed';
  else
    assert receipt->'result'=jsonb_build_object('organizationId',op->'organizationId',
      'organizationType',scenario,'status','suspended');
    assert exists(select from carelink_private.logins
      where id=pg_temp.uid(case when scenario='hospital' then 104 else 106 end) and ended_at is not null);

    -- Reactivation needs a new challenge and fresh login. Old staff sessions stay revoked.
    op:=op || jsonb_build_object('expectedStatus','suspended','status','active');
    perform pg_temp.claims(5);
    set local role authenticated;
    challenge:=(public.a_prepare_admin_operation(op)->>'operationId')::uuid;
    reset role;
    insert into auth.sessions(id,user_id) values(pg_temp.uid(206),pg_temp.uid(5));
    insert into carelink_private.logins(id,user_id,site,role,expires_at,created_at)
      values(pg_temp.uid(206),pg_temp.uid(5),'admin','main_admin',now()+interval '10 minutes',clock_timestamp());
    set local role service_role;
    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    receipt:=public.a_confirm_admin_operation(pg_temp.uid(105),pg_temp.uid(206),challenge);
    reset role;
    assert receipt->>'ok'='true' and receipt->>'operationId'=challenge::text;
    assert receipt->'result'=jsonb_build_object('organizationId',op->'organizationId',
      'organizationType',scenario,'status','active');
    if scenario='hospital' then
      assert (select account_status='active' from hospitals where id=pg_temp.uid(30));
    else
      assert (select account_status='active' from laboratories where id=pg_temp.uid(32));
    end if;
    assert exists(select from carelink_private.logins
      where id=pg_temp.uid(case when scenario='hospital' then 104 else 106 end) and ended_at is not null);
  end if;
end $$;
rollback;
