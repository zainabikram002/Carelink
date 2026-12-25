begin;
do $$
declare
  uid uuid:=gen_random_uuid();
  other_user uuid:=gen_random_uuid();
  token uuid;
  data jsonb:='{"qualification":"Test","specialty":"Test","yearsExperience":5,"verificationConsent":true,"workplace":"independent"}';
begin
  assert not has_function_privilege('authenticated','public.a_stage_doctor_enrollment(uuid,text,text,text,text,text,text,text,text,jsonb)','execute');
  assert not has_function_privilege('anon','public.a_complete_doctor_enrollment(uuid,jsonb)','execute');
  assert not has_function_privilege('authenticated','public.a_complete_doctor_enrollment(uuid,jsonb)','execute');
  assert has_function_privilege('service_role','public.a_complete_doctor_enrollment(uuid,jsonb)','execute');
  insert into auth.users(id,email,email_confirmed_at) values
    (uid,'stage@carelink.invalid',now()),(other_user,'other-stage@carelink.invalid',now());
  begin
    perform public.a_stage_doctor_enrollment(uid,'stage@carelink.invalid','+923000000009','Test','test-26',
      other_user||'/l.pdf',uid||'/d.pdf',uid||'/p.jpg','v6',data);
    raise exception 'Foreign evidence accepted';
  exception when raise_exception then assert sqlerrm='VALIDATION_FAILED',sqlerrm; end;
  token:=public.a_stage_doctor_enrollment(uid,'stage@carelink.invalid','+923000000009','Test','test-26',
    uid||'/l.pdf',uid||'/d.pdf',uid||'/p.jpg','v6',data);
  begin
    perform public.a_stage_doctor_enrollment(uid,'stage@carelink.invalid','+923000000009','Test','test-26',
      uid||'/l.pdf',uid||'/d.pdf',uid||'/p.jpg','v6',data);
    raise exception 'Duplicate active grant accepted';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  data:=data||jsonb_build_object('enrollmentId',token);
  begin
    perform public.a_complete_doctor_enrollment(other_user,data);
    raise exception 'Cross-account completion accepted';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  if to_regprocedure('public.register_doctor(jsonb)') is not null then
    assert public.a_complete_doctor_enrollment(uid,data)->>'licenceStatus'='pending';
    assert exists(select from public.doctors where user_id=uid and registration_number='TEST-26');
    begin
      perform public.a_complete_doctor_enrollment(uid,data);
      raise exception 'Replay accepted';
    exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  end if;
end $$;
rollback;
