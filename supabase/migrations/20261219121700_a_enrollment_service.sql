-- Called only by a trusted evidence validator after private upload inspection.
-- Never map a browser body directly to this service-only function.
create function public.a_stage_doctor_enrollment(
  owner_id uuid, verified_email text, verified_phone text, professional_name text,
  professional_number text, licence_key text, degree_key text, photo_key text,
  consent_revision text, details jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare
  token uuid;
  object_key text;
  hospital uuid;
begin
  perform 1 from auth.users u where u.id=owner_id and u.deleted_at is null
    and u.email_confirmed_at is not null and lower(u.email)=lower(btrim(verified_email))
    for update;
  if not found or exists(select from public.profiles p where p.id=owner_id)
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;

  if jsonb_typeof(details) is distinct from 'object'
    or details-array['qualification','specialty','yearsExperience','verificationConsent','workplace','hospitalId','department'] <> '{}'::jsonb
    or details->'verificationConsent' is distinct from 'true'::jsonb
    or jsonb_typeof(details->'yearsExperience') is distinct from 'number'
    or coalesce(details->>'yearsExperience','') !~ '^[0-9]{1,2}$'
    or jsonb_typeof(details->'qualification') is distinct from 'string'
    or jsonb_typeof(details->'specialty') is distinct from 'string'
    or coalesce(details->>'workplace','') not in ('independent','hospital')
    or coalesce(upper(btrim(professional_number)),'') !~ '^[A-Z0-9][A-Z0-9/-]{0,63}$'
    or coalesce(photo_key,'') !~ '[.](jpeg|jpg|png)$'
    then raise exception 'VALIDATION_FAILED'; end if;
  foreach object_key in array array[licence_key,degree_key,photo_key] loop
    if coalesce(object_key,'') !~ ('^'||owner_id::text||'/[a-zA-Z0-9_-]+[.](pdf|jpeg|jpg|png)$')
      then raise exception 'VALIDATION_FAILED'; end if;
  end loop;
  if details->>'workplace'='hospital' then
    hospital:=(details->>'hospitalId')::uuid;
    if hospital is null or jsonb_typeof(details->'department') is distinct from 'string'
      then raise exception 'VALIDATION_FAILED'; end if;
  elsif details ?| array['hospitalId','department'] then raise exception 'VALIDATION_FAILED';
  end if;
  if exists(select from public.doctors where registration_number=upper(btrim(professional_number)))
    or exists(select from carelink_private.doctor_enrollments where user_id=owner_id and expires_at>clock_timestamp())
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  insert into carelink_private.doctor_enrollments(user_id,email,full_name,phone,registration_number,
    licence_path,degree_path,photo_path,qualification,specialty,years_experience,hospital_id,department,
    consent_version,expires_at)
  values(owner_id,lower(btrim(verified_email)),btrim(professional_name),verified_phone,upper(btrim(professional_number)),
    licence_key,degree_key,photo_key,btrim(details->>'qualification'),btrim(details->>'specialty'),
    (details->>'yearsExperience')::integer,hospital,btrim(details->>'department'),consent_revision,
    clock_timestamp()+interval '10 minutes') returning id into token;
  return token;
end $$;

-- C's register_doctor is installed later. Bind the grant and consume in one transaction.
create function public.a_complete_doctor_enrollment(owner_id uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog,pg_temp as $$
declare receipt jsonb;
begin
  perform 1 from auth.users where id=owner_id and deleted_at is null and email_confirmed_at is not null for share;
  if not found then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  perform 1 from carelink_private.doctor_enrollments where user_id=owner_id
    and id=(payload->>'enrollmentId')::uuid and expires_at>clock_timestamp() for update;
  if not found or to_regprocedure('public.register_doctor(jsonb)') is null
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  execute 'select public.register_doctor($1)' into receipt using payload;
  if receipt->>'licenceStatus' is distinct from 'pending'
    or receipt->>'affiliationStatus' is distinct from
      (case when payload->>'workplace'='hospital' then 'pending' else 'not_requested' end)
    then raise exception 'REGISTRATION_NOT_CONFIRMED'; end if;
  return receipt;
end $$;
revoke all on function public.a_stage_doctor_enrollment(uuid,text,text,text,text,text,text,text,text,jsonb),
  public.a_complete_doctor_enrollment(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.a_stage_doctor_enrollment(uuid,text,text,text,text,text,text,text,text,jsonb),
  public.a_complete_doctor_enrollment(uuid,jsonb) to service_role;
