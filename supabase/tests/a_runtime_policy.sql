begin;
insert into public.platform_settings(key,value) values ('login_attempts','2'),('evidence_mib','3');
do $$
declare t uuid;
begin
  assert not has_function_privilege('authenticated','public.a_doctor_evidence_limit_bytes()','execute');
  assert not has_table_privilege('service_role','carelink_private.a_runtime_policy_approvals','insert');
  assert public.a_doctor_evidence_limit_bytes()=10485760;
  assert carelink_private.a_runtime_limit('login_attempts')=5;
  insert into carelink_private.a_runtime_policy_approvals values ('login_attempts',1,5),('evidence_mib',1,10);
  assert public.a_doctor_evidence_limit_bytes()=3145728;
  begin
    update public.platform_settings set value='11' where key='evidence_mib';
    raise exception 'invalid write';
  exception when raise_exception then assert sqlerrm='VALIDATION_FAILED'; end;
  delete from public.platform_settings where key='evidence_mib';
  begin
    perform public.a_doctor_evidence_limit_bytes();
    raise exception 'invalid policy accepted';
  exception when raise_exception then assert sqlerrm='POLICY_UNAVAILABLE'; end;
  for i in 1..2 loop
    t:=(public.a_begin_login('fictional@example.invalid','portal','patient')->>'attempt')::uuid;
    assert t is not null;
    perform public.a_finish_login(t,null,null);
  end loop;
  assert (select locked_until>clock_timestamp() from public.auth_attempts where id=t);
  assert public.a_begin_login('fictional@example.invalid','portal','patient')->>'code'='RATE_LIMITED';
  update public.platform_settings set value='5' where key='login_attempts';
  insert into public.platform_settings(key,value) values ('evidence_mib','10');
  assert public.a_doctor_evidence_limit_bytes()=10485760;
  assert carelink_private.a_runtime_limit('login_attempts')=5;
  assert public.a_begin_login('fictional@example.invalid','portal','patient')->>'code'='RATE_LIMITED';
end $$;
rollback;
