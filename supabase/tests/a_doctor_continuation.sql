begin;
do $$
declare
  u uuid:=gen_random_uuid();
  login uuid:=gen_random_uuid();
  paths text[]:=array[u||'/'||gen_random_uuid()||'.pdf',u||'/'||gen_random_uuid()||'.pdf',
    u||'/'||gen_random_uuid()||'.jpg'];
  e uuid;
  args jsonb:='{"qualification":"Test","specialty":"Test","yearsExperience":5,"verificationConsent":true,"workplace":"independent"}';
  orphans jsonb;
begin
  assert not has_function_privilege('authenticated','public.a_reserve_doctor_evidence(uuid,uuid,text,text[],boolean)','execute');
  assert not has_function_privilege('service_role','public.a_reserve_doctor_evidence(uuid,uuid,text,text[])','execute');
  assert not has_function_privilege('service_role','public.a_doctor_enrollment_context(uuid,uuid,text)','execute');
  assert not has_function_privilege('service_role','public.register_doctor(jsonb)','execute');
  assert not has_function_privilege('service_role','public.a_complete_doctor_enrollment(uuid,jsonb)','execute');
  insert into auth.users(id,email,phone) values(u,'stage@carelink.invalid',null);
  insert into auth.sessions(id,user_id) values(login,u);
  insert into carelink_private.a_doctor_policy values('v7',sha256('fixture'::bytea),true);
  begin
    perform public.a_doctor_enrollment_context(u,login,'v7',true);
    raise exception 'unconfirmed email';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  update auth.users set email_confirmed_at=now() where id=u;
  set local role service_role;
  assert jsonb_typeof(public.a_doctor_enrollment_context(u,login,'v7',true))='array';
  assert public.a_reserve_doctor_evidence(u,login,'v7',paths,true);
  e:=public.a_stage_doctor_enrollment(u,'stage@carelink.invalid',null,'Example','DOC-39',
    paths[1],paths[2],paths[3],'v7',args);
  args:=args||jsonb_build_object('enrollmentId',e);
  begin
    perform public.a_complete_doctor_enrollment(u,args,gen_random_uuid());
    raise exception 'cross-login completion';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  reset role;
  assert not exists(select from public.role_assignments where user_id=u);
  update carelink_private.a_doctor_policy set is_current=false;
  begin
    perform public.a_complete_doctor_enrollment(u,args,login);
    raise exception 'accepted stale policy';
  exception when raise_exception then assert sqlerrm='CONSENT_POLICY_CHANGED',sqlerrm; end;
  update carelink_private.a_doctor_policy set is_current=true;
  set local role service_role;
  for i in 1..4 loop
    paths:=array[u||'/'||gen_random_uuid()||'.pdf',u||'/'||gen_random_uuid()||'.pdf',u||'/'||gen_random_uuid()||'.jpg'];
    assert public.a_reserve_doctor_evidence(u,login,'v7',paths,true);
  end loop;
  assert not public.a_reserve_doctor_evidence(u,login,'v7',paths,true);
  assert public.a_complete_doctor_enrollment(u,args,login)->>'licenceStatus'='pending';
  begin
    perform public.a_complete_doctor_enrollment(u,args,login);
    raise exception 'replayed receipt';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  reset role;
  assert exists(select from public.consents where user_id=u and type='doctor_verification' and version='v7');
  update carelink_private.a_evidence_attempts set created_at=now()-interval '2 hours';
  orphans:=public.a_expired_doctor_evidence();
  assert jsonb_array_length(orphans)=4;
  assert jsonb_array_length(public.a_expired_doctor_evidence((orphans->0->>'id')::uuid))=3;
end $$;
rollback;
