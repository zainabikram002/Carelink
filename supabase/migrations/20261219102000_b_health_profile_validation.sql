-- Validate health-profile fields in the trusted database boundary.
create or replace function public.b_upsert_my_health_profile(p_profile jsonb)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_patient uuid := public.b_my_patient_id();
  v_result jsonb;
  v_allergies jsonb;
  v_conditions jsonb;
  v_medications jsonb;
  v_patient_medications jsonb;
  v_devices jsonb;
  v_emergency jsonb;
  v_blood_group text;
begin
  if p_profile is null or jsonb_typeof(p_profile) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE';
  end if;

  v_blood_group := coalesce(p_profile->>'bloodGroup', 'unknown');
  if v_blood_group not in ('unknown','Unknown','A-positive','A-negative','B-positive','B-negative',
      'AB-positive','AB-negative','O-positive','O-negative') then
    raise exception using errcode = '22023', message = 'INVALID_BLOOD_GROUP';
  end if;

  v_allergies := coalesce(p_profile->'allergies', '[]'::jsonb);
  if jsonb_typeof(v_allergies) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_ALLERGY';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_allergies) item
    where jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'name') is distinct from 'string'
       or nullif(btrim(item->>'name'), '') is null
       or jsonb_typeof(item->'severity') is distinct from 'string'
       or item->>'severity' not in ('mild','moderate','severe')
       or jsonb_typeof(item->'reaction') is distinct from 'string'
       or nullif(btrim(item->>'reaction'), '') is null
  ) then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_ALLERGY';
  end if;

  v_conditions := coalesce(p_profile->'chronicConditions', '[]'::jsonb);
  if jsonb_typeof(v_conditions) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_CONDITION';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_conditions) item
    where jsonb_typeof(item) is distinct from 'string' or nullif(btrim(item #>> '{}'), '') is null
  ) then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_CONDITION';
  end if;

  v_devices := coalesce(p_profile->'devices', '[]'::jsonb);
  if jsonb_typeof(v_devices) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_DEVICE';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_devices) item
    where jsonb_typeof(item) is distinct from 'string' or nullif(btrim(item #>> '{}'), '') is null
  ) then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_DEVICE';
  end if;

  v_medications := coalesce(p_profile->'medications', '[]'::jsonb);
  if jsonb_typeof(v_medications) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_MEDICATION';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_medications) item
    where jsonb_typeof(item) is distinct from 'object'
       or jsonb_typeof(item->'name') is distinct from 'string'
       or nullif(btrim(item->>'name'), '') is null
       or jsonb_typeof(item->'source') is distinct from 'string'
       or item->>'source' not in ('patient','doctor')
       or (item ? 'details' and jsonb_typeof(item->'details') not in ('string','null'))
  ) then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_MEDICATION';
  end if;
  -- This table stores only patient-reported medication data. Doctor-authored
  -- medication entries remain read-only in their owning clinical module.
  select coalesce(jsonb_agg(item), '[]'::jsonb) into v_patient_medications
    from jsonb_array_elements(v_medications) item where item->>'source' = 'patient';

  v_emergency := coalesce(p_profile->'emergencyContact', '{}'::jsonb);
  if jsonb_typeof(v_emergency) is distinct from 'object'
     or jsonb_typeof(v_emergency->'name') is distinct from 'string'
     or nullif(btrim(v_emergency->>'name'), '') is null
     or jsonb_typeof(v_emergency->'relation') is distinct from 'string'
     or nullif(btrim(v_emergency->>'relation'), '') is null
     or jsonb_typeof(v_emergency->'phone') is distinct from 'string'
     or nullif(btrim(v_emergency->>'phone'), '') is null then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_EMERGENCY_CONTACT';
  end if;
  if p_profile ? 'organDonor' and jsonb_typeof(p_profile->'organDonor') is distinct from 'boolean' then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_DONOR_FLAG';
  end if;
  if p_profile ? 'pregnant' and jsonb_typeof(p_profile->'pregnant') not in ('boolean','null') then
    raise exception using errcode = '22023', message = 'INVALID_HEALTH_PROFILE_PREGNANCY';
  end if;
  if to_regprocedure('public.log_audit(text,text,uuid,jsonb,uuid,public.user_role)') is null then
    raise exception using errcode = '55000', message = 'AUDIT_SERVICE_UNAVAILABLE';
  end if;

  insert into public.b_health_profiles(patient_id, blood_group, allergies, chronic_conditions,
    patient_medications, devices, organ_donor, pregnant, emergency_contact)
  values (v_patient, v_blood_group, v_allergies, v_conditions,
    v_patient_medications, v_devices, coalesce((p_profile->>'organDonor')::boolean,false),
    (p_profile->>'pregnant')::boolean, v_emergency)
  on conflict (patient_id) do update set blood_group = excluded.blood_group,
    allergies = excluded.allergies, chronic_conditions = excluded.chronic_conditions,
    patient_medications = excluded.patient_medications, devices = excluded.devices,
    organ_donor = excluded.organ_donor, pregnant = excluded.pregnant,
    emergency_contact = excluded.emergency_contact, updated_at = now();

  execute 'select public.log_audit($1,$2,$3,$4)'
    using 'patient.health_profile_update', 'patient', v_patient, '{}'::jsonb;
  select public.b_get_my_health_profile() into v_result;
  return v_result;
end;
$$;

revoke all on function public.b_upsert_my_health_profile(jsonb) from public, anon;
grant execute on function public.b_upsert_my_health_profile(jsonb) to authenticated;
