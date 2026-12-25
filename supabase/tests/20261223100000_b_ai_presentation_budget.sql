-- Disposable PostgreSQL regression for the AI budget after the service-only guard.
begin;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,email_confirmed_at) values
  (pg_temp.uid(1),'ai-patient@carelink.invalid',clock_timestamp()),
  (pg_temp.uid(2),'ai-patient-2@carelink.invalid',clock_timestamp()),
  (pg_temp.uid(3),'ai-unbound@carelink.invalid',clock_timestamp());
insert into auth.sessions(id,user_id) values
  (pg_temp.uid(101),pg_temp.uid(1)),(pg_temp.uid(102),pg_temp.uid(2)),
  (pg_temp.uid(103),pg_temp.uid(3)),(pg_temp.uid(104),pg_temp.uid(1));
insert into public.profiles(id,full_name,email) values
  (pg_temp.uid(1),'AI Fictional Patient','ai-patient@carelink.invalid'),
  (pg_temp.uid(2),'AI Fictional Patient Two','ai-patient-2@carelink.invalid'),
  (pg_temp.uid(3),'AI Unbound User','ai-unbound@carelink.invalid');
insert into public.role_assignments(user_id,role,status) values
  (pg_temp.uid(1),'patient','active'),(pg_temp.uid(2),'patient','active');
insert into carelink_private.logins(id,user_id,site,role,expires_at) values
  (pg_temp.uid(101),pg_temp.uid(1),'portal','patient',clock_timestamp()+interval '10 minutes'),
  (pg_temp.uid(102),pg_temp.uid(2),'portal','patient',clock_timestamp()+interval '10 minutes'),
  (pg_temp.uid(104),pg_temp.uid(1),'portal','patient',clock_timestamp()-interval '1 minute');

do $$
begin
  assert not has_function_privilege('anon','public.b_ai_reserve_order(uuid,uuid,text)','EXECUTE');
  assert not has_function_privilege('authenticated','public.b_ai_reserve_order(uuid,uuid,text)','EXECUTE');
  assert has_function_privilege('service_role','public.b_ai_reserve_order(uuid,uuid,text)','EXECUTE');
  assert to_regprocedure('public.b_ai_reserve_order(text)') is null;
end $$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"10000000-0000-4000-8000-000000000101","role":"authenticated"}',true);
do $$
begin
  begin
    perform public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(101),'patient_lab_explanation');
    raise exception 'authenticated user called service-only reservation';
  exception when insufficient_privilege then null; end;
  begin
    perform (select count(*) from carelink_private.b_ai_order_budget);
    raise exception 'authenticated user read private budget table';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare n int;
begin
  -- A valid session must reject a missing task before consuming any quota.
  begin
    perform public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(101),null);
    raise exception 'NULL task was accepted';
  exception when raise_exception then
    if sqlerrm <> 'FORBIDDEN' then raise; end if;
  end;
  for n in 1..5 loop
    assert public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(101),'patient_lab_explanation');
  end loop;
  assert not public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(101),'patient_lab_explanation');
  begin
    perform public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(101),'doctor_record_summary');
    raise exception 'wrong role task was accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  begin
    perform public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(102),'patient_lab_explanation');
    raise exception 'user/session mismatch was accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  begin
    perform public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(104),'patient_lab_explanation');
    raise exception 'expired login was accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  begin
    perform public.b_ai_reserve_order(pg_temp.uid(3),pg_temp.uid(103),'patient_lab_explanation');
    raise exception 'unbound login was accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
end $$;
reset role;

-- The global cap applies across callers and cannot be bypassed by a new account.
update carelink_private.b_ai_order_budget set day_count=250 where scope_key='global';
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$ begin assert not public.b_ai_reserve_order(pg_temp.uid(2),pg_temp.uid(102),'patient_lab_explanation'); end $$;
reset role;

-- Suspension/revocation is checked in SQL, even after the Edge authorization step.
update public.profiles set account_status='suspended' where id=pg_temp.uid(1);
set local role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
begin
  begin
    perform public.b_ai_reserve_order(pg_temp.uid(1),pg_temp.uid(101),'patient_lab_explanation');
    raise exception 'suspended user was accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
end $$;
reset role;
rollback;
