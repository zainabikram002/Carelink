-- Keep the original enrollment transaction and invoke D through its private schema.
create or replace function public.c_prepare_doctor_registration(payload jsonb) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  e carelink_private.doctor_enrollments;
  doc uuid;
  verification uuid;
  path text;
  request_id uuid;
begin
  if jsonb_typeof(payload) is distinct from 'object'
    or payload - array['enrollmentId','qualification','specialty','yearsExperience','verificationConsent','workplace','hospitalId','department'] <> '{}'::jsonb
    or payload->'verificationConsent' is distinct from 'true'::jsonb
    then raise exception 'VALIDATION_FAILED'; end if;
  delete from carelink_private.doctor_enrollments
    where id=(payload->>'enrollmentId')::uuid and expires_at>clock_timestamp()
    returning * into e;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  if payload->>'workplace' is distinct from (case when e.hospital_id is null then 'independent' else 'hospital' end)
    or nullif(payload->>'hospitalId','') is distinct from e.hospital_id::text
    or nullif(payload->>'department','') is distinct from e.department
    or payload->'qualification' is distinct from to_jsonb(e.qualification)
    or payload->'specialty' is distinct from to_jsonb(e.specialty)
    or payload->'yearsExperience' is distinct from to_jsonb(e.years_experience)
    then raise exception 'VALIDATION_FAILED'; end if;
  foreach path in array array[e.licence_path,e.degree_path,e.photo_path] loop
    if path !~ ('^'||e.user_id::text||'/[a-zA-Z0-9_-]+[.](pdf|jpeg|jpg|png)$')
      then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  perform 1 from auth.users u where u.id=e.user_id and lower(u.email)=e.email
    and u.email_confirmed_at is not null and u.deleted_at is null for share;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  if e.hospital_id is not null then
    perform 1 from public.hospitals where id=e.hospital_id and account_status='active'
      and verification_status='approved' for share;
    if not found then raise exception 'FORBIDDEN'; end if;
    if to_regprocedure('carelink_private.d_enroll_affiliation(uuid,uuid,text)') is null
      then raise exception 'AFFILIATION_UNAVAILABLE'; end if;
  end if;
  insert into public.profiles(id,full_name,email,phone) values(e.user_id,e.full_name,e.email,e.phone);
  insert into public.doctors(user_id,registration_number) values(e.user_id,e.registration_number) returning id into doc;
  insert into public.role_assignments(user_id,role,status) values(e.user_id,'doctor','active');
  insert into public.consents(user_id,type,version) values(e.user_id,'doctor_verification',e.consent_version);
  insert into carelink_private.doctor_evidence values(doc,e.photo_path,e.specialty);
  insert into public.doctor_verifications(doctor_id,licence_path,degree_path)
    values(doc,e.licence_path,e.degree_path) returning id into verification;
  if e.hospital_id is not null then
    execute 'select carelink_private.d_enroll_affiliation($1,$2,$3)' into request_id using doc,e.hospital_id,e.department;
    if not exists(select from public.doctor_hospital_affiliations where id=request_id
      and doctor_id=doc and hospital_id=e.hospital_id and status='pending')
      then raise exception 'AFFILIATION_UNAVAILABLE'; end if;
  end if;
  perform public.log_audit('doctor.registration_pending','doctor',doc,'{}',e.user_id,'doctor');
  perform public.notify(r.user_id,'verification','Doctor verification pending','Review the pending application.',
    'doctor_verification',verification,'doctor-review:'||verification||':'||r.user_id)
    from public.role_assignments r join public.profiles p on p.id=r.user_id
    where r.role='main_admin' and r.status='active' and p.account_status='active';
  return jsonb_build_object('doctorId',doc,'licenceStatus','pending','affiliationStatus',
    case when e.hospital_id is null then 'not_requested' else 'pending' end);
end $$;
revoke all on function public.c_prepare_doctor_registration(jsonb) from public,anon,authenticated,service_role;
