-- Run immediately after 000_core.sql, as migration owner in a disposable local database.
begin;
do $$
declare
  tbl text;
  principal text;
  user_id uuid := gen_random_uuid();
  hospital uuid := gen_random_uuid();
  doctor uuid := gen_random_uuid();
  patient uuid := gen_random_uuid();
begin
  foreach tbl in array array[
    'profiles', 'patients', 'doctors', 'hospitals',
    'laboratories', 'private_clinic_applications', 'clinic_locations', 'role_assignments',
    'doctor_verifications', 'org_verifications', 'doctor_hospital_affiliations', 'access_requests',
    'access_sessions', 'emergency_access_logs', 'health_card_tokens', 'audit_logs',
    'notifications', 'security_flags', 'investigation_notes', 'platform_settings',
    'auth_attempts', 'consents'
  ] loop
    if not (select relrowsecurity from pg_class where oid = ('public.' || tbl)::regclass) then
      raise exception 'RLS disabled on %', tbl;
    end if;
    if (select count(*) from information_schema.columns
        where table_schema = 'public' and table_name = tbl
          and column_name in ('id','created_at','updated_at') and is_nullable = 'NO') <> 3 then
      raise exception 'Missing common columns on %', tbl;
    end if;
    foreach principal in array array['anon','authenticated'] loop
      if has_table_privilege(principal, 'public.' || tbl, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') then
        raise exception '% has direct grants on %', principal, tbl;
      end if;
    end loop;
  end loop;
  if has_table_privilege('service_role', 'public.audit_logs', 'UPDATE, DELETE, TRUNCATE') then
    raise exception 'Mutable audit history';
  end if;

  insert into auth.users (id) values (user_id);
  insert into public.profiles (id, full_name, email) values (user_id, 'Test', 'test@carelink.invalid');
  insert into public.hospitals (id, name) values (hospital, 'Test hospital');
  insert into public.doctors (id, user_id, registration_number) values (doctor, user_id, 'DEMO');
  insert into public.patients (id, user_id, carelink_id, identity_hash)
    values (patient, user_id, 'CL-DEMO-TEST', sha256('test'::bytea));
  insert into public.role_assignments (user_id, role) values (user_id, 'patient');
  begin
    insert into public.role_assignments (user_id, role) values (user_id, 'patient');
    raise exception 'Duplicate unscoped role';
  exception when unique_violation then null;
  end;
  begin
    insert into public.role_assignments (user_id, role) values (user_id, 'hospital_admin');
    raise exception 'Missing hospital tenant';
  exception when check_violation then null;
  end;
  begin
    insert into public.role_assignments (user_id, role, context_type, context_id)
      values (user_id, 'lab_staff', 'laboratory', hospital);
    raise exception 'Wrong organization type';
  exception when foreign_key_violation then null;
  end;
  insert into public.doctor_hospital_affiliations (doctor_id, hospital_id, initiated_by)
    values (doctor, hospital, user_id);
  begin
    insert into public.doctor_hospital_affiliations (doctor_id, hospital_id, initiated_by)
      values (doctor, hospital, user_id);
    raise exception 'Duplicate open affiliation';
  exception when unique_violation then null;
  end;
  begin
    insert into public.access_sessions
      (doctor_user_id, patient_id, context_type, context_id, type, scope, expires_at)
      values (user_id, patient, 'hospital', hospital, 'emergency', 'summary', now() + interval '121 minutes');
    raise exception 'Emergency duration exceeded two hours';
  exception when check_violation then null;
  end;
end $$;

set local role authenticated;
do $$
begin
  begin
    perform 1 from public.patients;
    raise exception 'Direct patient read allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.audit_logs where false;
    raise exception 'Audit delete allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.audit_logs set metadata = '{}' where false;
    raise exception 'Audit update allowed';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;
