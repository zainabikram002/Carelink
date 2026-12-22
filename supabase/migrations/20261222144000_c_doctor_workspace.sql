-- Proposed Phase 3.8C read-only projection. Depends on the reviewed A/D
-- helpers and C registration draft. No approval or clinical grant is issued.
begin;
create function public.c_get_my_doctor_workspace() returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,pg_temp
as $workspace$
declare
  l carelink_private.logins:=carelink_private.require_login('doctor');
  doc public.doctors%rowtype;
  result jsonb;
  requests jsonb;
  locations jsonb;
  hospitals jsonb;
begin
  if l.site<>'portal' then raise exception 'FORBIDDEN'; end if;
  select * into doc from public.doctors where user_id=l.user_id;
  if not found then raise exception 'FORBIDDEN'; end if;

  -- Only this doctor's applications and their public workplace labels.
  -- Exclude evidence paths, raw application payloads, reviewer identifiers,
  -- other users' profiles and any patient or clinical content.
  select coalesce(jsonb_agg(entry order by created_at desc,id),'[]'::jsonb) into requests
  from (
    select a.id,a.created_at,jsonb_strip_nulls(jsonb_build_object(
      'id',a.id,'kind','affiliation','workplaceId',h.id,'locationName',h.name,
      'status',a.status,'requestedBy',case when a.initiated_by=doc.user_id then 'doctor' else 'hospital' end,
      'inviteAccepted',case when a.initiated_by<>doc.user_id then a.status='approved' else null end,
      'note',nullif(left(a.note,1000),'')
    )) entry
    from public.doctor_hospital_affiliations a join public.hospitals h on h.id=a.hospital_id
    where a.doctor_id=doc.id
    union all
    select a.id,a.created_at,jsonb_strip_nulls(jsonb_build_object(
      'id',a.id,'kind','clinic','workplaceId',c.id,
      'locationName',coalesce(nullif(left(btrim(a.payload->>'name'),150),''),'Private clinic application'),
      'status',a.status,'note',nullif(left(a.note,1000),'')
    ))
    from public.private_clinic_applications a
    left join public.clinic_locations c on c.application_id=a.id and c.doctor_id=doc.id
    where a.doctor_id=doc.id
  ) q;

  -- Central A privilege helper checks account status, active role,
  -- professional licence, affiliation and organization approval.
  select coalesce(jsonb_agg(entry order by label,id),'[]'::jsonb) into locations
  from (
    select h.id,h.name label,jsonb_build_object('id',h.id,'name',h.name,'type','hospital') entry
    from public.hospitals h
    where carelink_private.allowed(doc.user_id,'portal','doctor','hospital',h.id)
      and public.has_doctor_privilege(doc.id,'hospital',h.id)
    union all
    select c.id,c.name,jsonb_build_object('id',c.id,'name',c.name,'type','clinic')
    from public.clinic_locations c where c.doctor_id=doc.id
      and carelink_private.allowed(doc.user_id,'portal','doctor','clinic',c.id)
      and public.has_doctor_privilege(doc.id,'clinic',c.id)
  ) q;

  select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'name',h.name) order by h.name,h.id),'[]'::jsonb)
  into hospitals from public.hospitals h
  where h.verification_status='approved' and h.account_status='active';

  select jsonb_build_object('doctorId',doc.id,'userId',l.user_id,
    'profile',jsonb_build_object(
      'fullName',p.full_name,'email',p.email,'phone',p.phone,'registrationNumber',doc.registration_number,
      'qualification',dp.qualification,'specialty',dp.specialty,'yearsExperience',dp.years_experience,
      'licenceStatus',v.status,'accountActive',p.account_status='active','requests',requests),
    'locations',locations,'hospitals',hospitals)
  into result
  from public.profiles p
  left join public.doctor_profiles dp on dp.doctor_id=doc.id
  left join public.doctor_verifications v on v.doctor_id=doc.id
  where p.id=doc.user_id;
  if result is null then raise exception 'FORBIDDEN'; end if;
  return result;
end;
$workspace$;
revoke all on function public.c_get_my_doctor_workspace() from public,anon,authenticated,service_role;
grant execute on function public.c_get_my_doctor_workspace() to authenticated;
commit;
