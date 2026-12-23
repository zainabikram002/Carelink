-- Disposable PostgreSQL regression for 20261223100000_b_ai_presentation_budget.sql.
begin;
create function pg_temp.uid(n int) returns uuid language sql immutable as $$
  select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;
insert into auth.users(id,email,email_confirmed_at) values
  (pg_temp.uid(1),'ai-patient@carelink.invalid',clock_timestamp()),
  (pg_temp.uid(2),'ai-patient-2@carelink.invalid',clock_timestamp()),
  (pg_temp.uid(3),'ai-unbound@carelink.invalid',clock_timestamp());
insert into auth.sessions(id,user_id) values
  (pg_temp.uid(101),pg_temp.uid(1)),(pg_temp.uid(102),pg_temp.uid(2)),(pg_temp.uid(103),pg_temp.uid(3));
insert into public.profiles(id,full_name,email) values
  (pg_temp.uid(1),'AI Fictional Patient','ai-patient@carelink.invalid'),
  (pg_temp.uid(2),'AI Fictional Patient Two','ai-patient-2@carelink.invalid'),
  (pg_temp.uid(3),'AI Unbound User','ai-unbound@carelink.invalid');
insert into public.role_assignments(user_id,role,status) values
  (pg_temp.uid(1),'patient','active'),(pg_temp.uid(2),'patient','active');
insert into carelink_private.logins(id,user_id,site,role,expires_at) values
  (pg_temp.uid(101),pg_temp.uid(1),'portal','patient',clock_timestamp()+interval '10 minutes'),
  (pg_temp.uid(102),pg_temp.uid(2),'portal','patient',clock_timestamp()+interval '10 minutes');

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"10000000-0000-4000-8000-000000000101","role":"authenticated"}',true);
do $$
declare n int;
begin
  for n in 1..5 loop
    assert public.b_ai_reserve_order('patient_lab_explanation');
  end loop;
  assert not public.b_ai_reserve_order('patient_lab_explanation');
  begin
    perform public.b_ai_reserve_order('doctor_record_summary');
    raise exception 'wrong role task was accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  begin
    perform public.b_ai_reserve_order('unknown_task');
    raise exception 'unknown task was accepted';
  exception when raise_exception then assert sqlerrm='FORBIDDEN',sqlerrm; end;
  begin
    perform (select count(*) from carelink_private.b_ai_order_budget);
    raise exception 'authenticated user read the private budget table';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000003","session_id":"10000000-0000-4000-8000-000000000103","role":"authenticated"}',true);
do $$
begin
  begin
    perform public.b_ai_reserve_order('patient_lab_explanation');
    raise exception 'unbound user was accepted';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED',sqlerrm; end;
end $$;
reset role;

-- A globally exhausted budget denies a different valid account as well.
update carelink_private.b_ai_order_budget set day_count=250 where scope_key='global';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000002","session_id":"10000000-0000-4000-8000-000000000102","role":"authenticated"}',true);
do $$ begin assert not public.b_ai_reserve_order('patient_lab_explanation'); end $$;
reset role;

-- Removing the active role rejects the formerly valid session.
update public.profiles set account_status='suspended' where id=pg_temp.uid(1);
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","session_id":"10000000-0000-4000-8000-000000000101","role":"authenticated"}',true);
do $$
begin
  begin
    perform public.b_ai_reserve_order('patient_lab_explanation');
    raise exception 'suspended user was accepted';
  exception when raise_exception then assert sqlerrm='UNAUTHENTICATED',sqlerrm; end;
end $$;
reset role;
rollback;
