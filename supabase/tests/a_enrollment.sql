-- Disposable bootstrap only. Grants represent previously validated fictional evidence.
begin;
do $$
declare
  uid uuid:=gen_random_uuid();
  token uuid:=gen_random_uuid();
  data jsonb:=jsonb_build_object('enrollmentId',token,'workplace','independent','verificationConsent',true,
    'qualification','Test','specialty','Test','yearsExperience',2);
  doc uuid;
begin
  assert not has_function_privilege('authenticated','public.c_prepare_doctor_registration(jsonb)','execute');
  assert not has_function_privilege('service_role','public.c_bookable_providers()','execute');
  assert not has_table_privilege('authenticated','carelink_private.doctor_enrollments','insert');
  assert (select is_nullable='YES' from information_schema.columns
    where table_schema='carelink_private' and table_name='doctor_enrollments' and column_name='phone'),
    'Email-only enrollment must not persist an unverified phone as verified data';
  insert into auth.users(id,email,email_confirmed_at) values(uid,'enroll@carelink.invalid',now());
  insert into carelink_private.doctor_enrollments(id,user_id,email,full_name,phone,registration_number,
    licence_path,degree_path,photo_path,qualification,specialty,years_experience,consent_version,expires_at)
    values(token,uid,'enroll@carelink.invalid','Fictional doctor',null,'TEST-A2',
    uid||'/licence.pdf',uid||'/degree.pdf',uid||'/photo.png','Test','Test',2,'test',now()-interval '1 minute');
  begin
    perform public.c_prepare_doctor_registration(data);
    raise exception 'Expired grant accepted';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  update carelink_private.doctor_enrollments set expires_at=now()+interval '5 minutes' where id=token;
  update auth.users set email_confirmed_at=null where id=uid;
  begin
    perform public.c_prepare_doctor_registration(data);
    raise exception 'Unconfirmed account accepted';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
  update auth.users set email_confirmed_at=now() where id=uid;
  begin
    perform public.c_prepare_doctor_registration(data||'{"licenceStatus":"approved"}'::jsonb);
    raise exception 'Attempted self-approval accepted';
  exception when raise_exception then assert sqlerrm='VALIDATION_FAILED',sqlerrm; end;
  if to_regprocedure('carelink_private.d_enroll_affiliation(uuid,uuid,text)') is null then
    declare hospital uuid:=gen_random_uuid();
    begin
      insert into public.hospitals(id,name,verification_status,account_status)
        values(hospital,'Fictional hospital','approved','active');
      update carelink_private.doctor_enrollments set hospital_id=hospital,department='Test' where id=token;
      perform public.c_prepare_doctor_registration(data||jsonb_build_object(
        'workplace','hospital','hospitalId',hospital,'department','Test'));
      raise exception 'Missing hospital workflow accepted';
    exception when raise_exception then assert sqlerrm='AFFILIATION_UNAVAILABLE',sqlerrm; end;
  end if;
  begin
    perform public.c_prepare_doctor_registration(data||'{"specialty":"altered"}'::jsonb);
    raise exception 'Tampered grant accepted';
  exception when raise_exception then assert sqlerrm='VALIDATION_FAILED',sqlerrm; end;
  assert not exists(select from public.profiles where id=uid);
  if to_regprocedure('carelink_private.d_enroll_affiliation(uuid,uuid,text)') is not null then
    declare hospital uuid:=gen_random_uuid();
    begin
      insert into public.hospitals(id,name,verification_status,account_status)
        values(hospital,'Fictional hospital','approved','active');
      update carelink_private.doctor_enrollments set hospital_id=hospital,department='Test' where id=token;
      data:=data||jsonb_build_object('workplace','hospital','hospitalId',hospital,'department','Test');
      if to_regprocedure('public.register_doctor(jsonb)') is not null then
        assert public.register_doctor(data)->>'affiliationStatus'='pending';
      else
        perform public.c_prepare_doctor_registration(data);
      end if;
      select id into strict doc from public.doctors where user_id=uid;
      assert exists(select from public.doctor_hospital_affiliations where doctor_id=doc and hospital_id=hospital and status='pending');
      assert not public.has_doctor_privilege(doc,'hospital',hospital);
      raise exception 'ROLLBACK_TEST';
    exception when raise_exception then
      if sqlerrm<>'ROLLBACK_TEST' then raise; end if;
    end;
    data:=(data-array['hospitalId','department'])||jsonb_build_object('workplace','independent');
  end if;
  if to_regprocedure('public.register_doctor(jsonb)') is not null then
    assert public.register_doctor(data)->>'licenceStatus'='pending';
  else
    perform public.c_prepare_doctor_registration(data);
  end if;
  select id into strict doc from public.doctors where user_id=uid;
  assert exists(select from public.doctor_verifications where doctor_id=doc and status='pending');
  assert not public.has_doctor_privilege(doc,'hospital',gen_random_uuid());
  assert exists(select from public.audit_logs where entity_id=doc and action='doctor.registration_pending');
  begin
    perform public.c_prepare_doctor_registration(data);
    raise exception 'Replay accepted';
  exception when raise_exception then assert sqlerrm='REGISTRATION_NOT_CONFIRMED',sqlerrm; end;
end $$;
rollback;
