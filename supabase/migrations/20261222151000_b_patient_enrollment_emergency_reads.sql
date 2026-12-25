-- Phase 3.9B: patient-owned registration writes and emergency-scoped reads.
-- The registration function is an internal transaction target for A's
-- confirmed-Auth a-patient-enrollment boundary. It is never a browser signup RPC.
begin;

create function public.b_complete_patient_registration(
  p_owner_id uuid,
  p_identity_hash bytea,
  p_registration jsonb,
  p_consent_versions jsonb
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,auth,carelink_private
as $b_register_patient$
declare
  auth_user auth.users%rowtype;
  existing public.patients%rowtype;
  patient_id uuid;
  carelink_id text;
  dob date;
  emergency_contact jsonb;
  consent_type text;
  consent_version text;
begin
  if p_owner_id is null or p_identity_hash is null or octet_length(p_identity_hash)<>32
     or jsonb_typeof(p_registration) is distinct from 'object'
     or jsonb_typeof(p_consent_versions) is distinct from 'object' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  if (p_registration - array['fullName','dateOfBirth','gender','identityType','phone','address','emergencyContact','consents'])<>'{}'::jsonb
     or (p_consent_versions - array['terms','privacy','emergency'])<>'{}'::jsonb
     or (select count(*) from jsonb_object_keys(p_consent_versions))<>3 then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;

  select * into auth_user from auth.users where id=p_owner_id for update;
  if not found or auth_user.email is null or auth_user.email_confirmed_at is null
     or auth_user.phone is null or auth_user.phone_confirmed_at is null
     or jsonb_typeof(p_registration->'fullName') is distinct from 'string'
     or nullif(btrim(p_registration->>'fullName'),'') is null or length(p_registration->>'fullName')>160
     or jsonb_typeof(p_registration->'dateOfBirth') is distinct from 'string'
     or jsonb_typeof(p_registration->'gender') is distinct from 'string'
     or p_registration->>'gender' not in ('female','male','other','prefer_not_to_say')
     or jsonb_typeof(p_registration->'identityType') is distinct from 'string'
     or p_registration->>'identityType' not in ('cnic','passport')
     or jsonb_typeof(p_registration->'phone') is distinct from 'string'
     or p_registration->>'phone' is distinct from auth_user.phone
     or auth_user.phone !~ '^\+[1-9][0-9]{7,14}$'
     or jsonb_typeof(p_registration->'address') is distinct from 'string'
     or length(p_registration->>'address')>500
     or jsonb_typeof(p_registration->'consents') is distinct from 'object'
     or (p_registration->'consents' - array['terms','privacy','emergency'])<>'{}'::jsonb
     or (p_registration->'consents')<> '{"terms":true,"privacy":true,"emergency":true}'::jsonb then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  begin
    dob:=(p_registration->>'dateOfBirth')::date;
  exception when others then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end;
  if dob>(current_date-interval '18 years')::date or dob<'1900-01-01' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;

  emergency_contact:=p_registration->'emergencyContact';
  if jsonb_typeof(emergency_contact) is distinct from 'object' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  if emergency_contact-array['name','relation','phone']<>'{}'::jsonb
     or (select count(*) from jsonb_object_keys(emergency_contact))<>3
     or jsonb_typeof(emergency_contact->'name') is distinct from 'string'
     or nullif(btrim(emergency_contact->>'name'),'') is null or length(emergency_contact->>'name')>160
     or jsonb_typeof(emergency_contact->'relation') is distinct from 'string'
     or nullif(btrim(emergency_contact->>'relation'),'') is null or length(emergency_contact->>'relation')>80
     or jsonb_typeof(emergency_contact->'phone') is distinct from 'string'
     or emergency_contact->>'phone' !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end if;
  foreach consent_type in array array['terms','privacy','emergency'] loop
    consent_version:=p_consent_versions->>consent_type;
    if jsonb_typeof(p_consent_versions->consent_type) is distinct from 'string'
       or nullif(btrim(consent_version),'') is null or length(consent_version)>128 then
      raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
    end if;
  end loop;

  -- An exact owner retry returns the first committed result without creating a
  -- second patient or consent set. A conflicting identity never identifies the
  -- other account to the caller.
  select * into existing from public.patients where user_id=p_owner_id for update;
  if found then
    if existing.identity_hash<>p_identity_hash
       or not exists(select from public.b_patient_details d where d.patient_id=existing.id
         and d.date_of_birth=dob and d.identity_type=p_registration->>'identityType'
         and d.gender=p_registration->>'gender' and d.address=p_registration->>'address'
         and d.emergency_contact=emergency_contact)
       or exists(select from unnest(array['terms','privacy','emergency']) t
         where not exists(select from public.consents c where c.user_id=p_owner_id
           and c.type=t and c.version=p_consent_versions->>t)) then
      raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
    end if;
    return jsonb_build_object('patientId',existing.id,'carelinkId',existing.carelink_id);
  end if;

  begin
    insert into public.profiles(id,full_name,email,phone)
      values(p_owner_id,btrim(p_registration->>'fullName'),lower(auth_user.email),auth_user.phone);
    carelink_id:='CL-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    insert into public.patients(user_id,carelink_id,identity_hash)
      values(p_owner_id,carelink_id,p_identity_hash) returning id into patient_id;
    insert into public.b_patient_details(patient_id,date_of_birth,gender,identity_type,address,emergency_contact)
      values(patient_id,dob,p_registration->>'gender',p_registration->>'identityType',
        btrim(p_registration->>'address'),emergency_contact);
    insert into public.b_health_profiles(patient_id,emergency_contact) values(patient_id,emergency_contact);
    foreach consent_type in array array['terms','privacy','emergency'] loop
      insert into public.consents(user_id,type,version)
        values(p_owner_id,consent_type,p_consent_versions->>consent_type);
    end loop;
    perform public.log_audit('patient.registered','patient',patient_id,
      jsonb_build_object('consentTypes',jsonb_build_array('terms','privacy','emergency')),
      p_owner_id,'patient');
  exception when unique_violation then
    raise exception using errcode='22023',message='REGISTRATION_UNAVAILABLE';
  end;
  return jsonb_build_object('patientId',patient_id,'carelinkId',carelink_id);
end;
$b_register_patient$;
revoke all on function public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.b_complete_patient_registration(uuid,bytea,jsonb,jsonb) to service_role;

do $b_emergency_dependencies$
begin
  if to_regprocedure('public.a_emergency_state(uuid)') is null
     or to_regprocedure('public.has_private_emergency_access(uuid,uuid,text)') is null
     or to_regprocedure('carelink_private.b_clinical_record_facts(text,jsonb)') is null
     or to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception 'A emergency session and B clinical fact bridges are required';
  end if;
end;
$b_emergency_dependencies$;

create function public.b_get_emergency_view(p_session_id uuid) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,carelink_private
as $b_emergency_view$
declare
  a jsonb;
  s public.access_sessions%rowtype;
  p public.patients%rowtype;
  d public.b_patient_details%rowtype;
  h public.b_health_profiles%rowtype;
  result jsonb;
begin
  if p_session_id is null then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  a:=public.a_emergency_state(p_session_id);
  if a->>'status' is distinct from 'active' then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  select * into s from public.access_sessions where id=p_session_id and type='emergency';
  if not found or s.patient_id is null or s.context_id is null
     or s.scope not in ('summary','shared','private') then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  select * into p from public.patients where id=s.patient_id;
  select * into d from public.b_patient_details where patient_id=s.patient_id;
  select * into h from public.b_health_profiles where patient_id=s.patient_id;
  if p.id is null or d.patient_id is null or h.patient_id is null then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  select jsonb_build_object(
    'status','active','sessionId',s.id,'patientRef',p.id,'maskedRef','CL-…'||right(p.carelink_id,4),
    'workplaceId',s.context_id,'expiresAt',a->>'expiresAt','level',s.scope,
    'privateCategory',case when s.scope='private' then s.private_category else null end,
    'summary',jsonb_build_object(
      'bloodGroup',nullif(h.blood_group,'unknown'),
      'allergies',coalesce((select jsonb_agg(coalesce(x->>'name',x->>'allergen',x::text))
        from jsonb_array_elements(h.allergies) x),'[]'::jsonb),
      'chronicConditions',coalesce((select jsonb_agg(coalesce(x->>'name',x::text))
        from jsonb_array_elements(h.chronic_conditions) x),'[]'::jsonb),
      'currentMedications',coalesce((select jsonb_agg(coalesce(x->>'name',x->>'drug',x::text))
        from jsonb_array_elements(h.patient_medications) x),'[]'::jsonb),
      'implants',coalesce((select jsonb_agg(coalesce(x->>'name',x::text))
        from jsonb_array_elements(h.devices) x),'[]'::jsonb),
      'organDonor',case when h.organ_donor then 'Yes' else null end,
      'emergencyContact',nullif(concat_ws(' · ',d.emergency_contact->>'name',d.emergency_contact->>'relation',d.emergency_contact->>'phone'),''),
      'recentSharedDiagnoses',coalesce((select jsonb_agg(x.title order by x.event_date desc,x.id)
        from (select r.id,r.title,r.event_date from public.b_medical_records r
          where r.patient_id=p.id and r.record_type='diagnosis' and r.status='active'
            and r.visibility='shared' order by r.event_date desc,r.id limit 3) x),'[]'::jsonb)
    ),
    'records',case when s.scope='summary' then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'date',r.event_date,
        'visibility',r.visibility,'category',r.record_type) order by r.event_date desc,r.id)
      from public.b_medical_records r where r.patient_id=p.id and r.status='active'
        and (r.visibility='shared' or (s.scope='private' and r.visibility='private'
          and r.record_type=s.private_category
          and public.has_private_emergency_access(p_session_id,p.id,r.record_type)))),'[]'::jsonb) end
  ) into result;
  perform public.log_audit('emergency.summary_read','access_session',s.id,
    jsonb_build_object('level',s.scope,'workplaceId',s.context_id),auth.uid(),'doctor');
  return result;
end;
$b_emergency_view$;
revoke all on function public.b_get_emergency_view(uuid) from public,anon;
grant execute on function public.b_get_emergency_view(uuid) to authenticated;

create function public.b_get_emergency_record_detail(p_session_id uuid,p_record_id uuid) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,carelink_private
as $b_emergency_detail$
declare
  a jsonb;
  s public.access_sessions%rowtype;
  r public.b_medical_records%rowtype;
  patient_ref uuid;
  facts jsonb;
begin
  if p_session_id is null or p_record_id is null then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  a:=public.a_emergency_state(p_session_id);
  if a->>'status' is distinct from 'active' or a->>'level'='summary' then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  select * into s from public.access_sessions where id=p_session_id and type='emergency';
  if not found then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  select * into r from public.b_medical_records where id=p_record_id and patient_id=s.patient_id and status='active';
  if not found or not (r.visibility='shared' or (r.visibility='private' and a->>'level'='private'
      and r.record_type=a->>'privateCategory'
      and public.has_private_emergency_access(p_session_id,s.patient_id,r.record_type))) then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  patient_ref:=s.patient_id;
  select coalesce(jsonb_agg(item->>'text' order by ordinal),'[]'::jsonb) into facts
    from jsonb_array_elements(carelink_private.b_clinical_record_facts(r.record_type,r.payload))
      with ordinality as rows(item,ordinal);
  perform public.log_audit('emergency.record_read','medical_record',r.id,
    jsonb_build_object('sessionId',s.id,'workplaceId',s.context_id,'category',r.record_type),auth.uid(),'doctor');
  return jsonb_build_object('sessionId',s.id,'patientRef',patient_ref,'workplaceId',s.context_id,
    'record',jsonb_build_object('id',r.id,'title',r.title,'date',r.event_date,'visibility',r.visibility,'category',r.record_type),
    'facts',facts);
end;
$b_emergency_detail$;
revoke all on function public.b_get_emergency_record_detail(uuid,uuid) from public,anon;
grant execute on function public.b_get_emergency_record_detail(uuid,uuid) to authenticated;

commit;
