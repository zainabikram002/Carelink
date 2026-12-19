-- Disposable PostgreSQL only. Test providers must satisfy real A privileges.
create function public.c_bookable_providers() returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'doctorId',d.id,'approved',true,'active',true,'name',p.full_name,'specialty','Test',
    'location',jsonb_build_object('kind','hospital','name',h.name,'id',h.id)
  )), '[]'::jsonb)
  from public.doctors d join public.profiles p on p.id=d.user_id
  join public.doctor_hospital_affiliations a on a.doctor_id=d.id
  join public.hospitals h on h.id=a.hospital_id
  where a.status='approved' and public.has_doctor_privilege(d.id,'hospital',h.id)
$$;
revoke all on function public.c_bookable_providers() from public,anon,authenticated,service_role;
